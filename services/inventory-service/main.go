// inventory-service reserves stock atomically, so concurrent Black Friday
// orders can never oversell a product.
package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"strconv"

	"github.com/redis/go-redis/v9"
)

// Reserves every line or none of them. Returns 0 on success, otherwise the
// 1-based index of the first line without enough stock.
var reserveScript = redis.NewScript(`
for i, key in ipairs(KEYS) do
  if tonumber(redis.call('GET', key) or '0') < tonumber(ARGV[i]) then return i end
end
for i, key in ipairs(KEYS) do redis.call('DECRBY', key, ARGV[i]) end
return 0`)

type line struct {
	ProductID int `json:"productId"`
	Quantity  int `json:"quantity"`
}

type request struct {
	Items []line `json:"items"`
}

func (r request) valid() bool {
	if len(r.Items) == 0 || len(r.Items) > 50 {
		return false
	}
	seen := map[int]bool{}
	for _, l := range r.Items {
		if l.ProductID <= 0 || l.Quantity <= 0 || seen[l.ProductID] {
			return false
		}
		seen[l.ProductID] = true
	}
	return true
}

func stockKey(id int) string { return "stock:" + strconv.Itoa(id) }

func main() {
	rdb := redis.NewClient(&redis.Options{Addr: env("REDIS_ADDR", "localhost:6379"), PoolSize: 20})
	products, err1 := strconv.Atoi(env("PRODUCT_COUNT", "12"))
	initial, err2 := strconv.Atoi(env("INITIAL_STOCK", "100000"))
	if err := errors.Join(err1, err2); err != nil {
		log.Fatal(err)
	}

	// Seeding is idempotent (SETNX) and runs on every readiness check, so a
	// Redis that starts late or loses its data is seeded again.
	ready := func(ctx context.Context) error {
		pipe := rdb.Pipeline()
		for id := 1; id <= products; id++ {
			pipe.SetNX(ctx, stockKey(id), initial, 0)
		}
		_, err := pipe.Exec(ctx)
		return err
	}

	mux := http.NewServeMux()
	handle(mux, "GET", "/api/inventory/{productId}", func(w http.ResponseWriter, r *http.Request) {
		id, err := strconv.Atoi(r.PathValue("productId"))
		if err != nil || id <= 0 {
			writeError(w, http.StatusBadRequest, "invalid product id")
			return
		}
		stock, err := rdb.Get(r.Context(), stockKey(id)).Int()
		if errors.Is(err, redis.Nil) {
			writeError(w, http.StatusNotFound, "product not found")
			return
		}
		if err != nil {
			writeError(w, http.StatusServiceUnavailable, "inventory store unavailable")
			return
		}
		writeJSON(w, http.StatusOK, map[string]int{"productId": id, "stock": stock})
	})

	// Internal routes: they are not exposed by the ingress.
	handle(mux, "POST", "/internal/inventory/reserve", func(w http.ResponseWriter, r *http.Request) {
		var req request
		if !readJSON(w, r, &req) {
			return
		}
		if !req.valid() {
			writeError(w, http.StatusBadRequest, "items must be unique with positive quantities")
			return
		}
		keys, args := make([]string, len(req.Items)), make([]any, len(req.Items))
		for i, l := range req.Items {
			keys[i], args[i] = stockKey(l.ProductID), l.Quantity
		}
		failed, err := reserveScript.Run(r.Context(), rdb, keys, args...).Int()
		if err != nil {
			writeError(w, http.StatusServiceUnavailable, "inventory store unavailable")
			return
		}
		if failed > 0 {
			writeError(w, http.StatusConflict, "product "+strconv.Itoa(req.Items[failed-1].ProductID)+" is out of stock")
			return
		}
		writeJSON(w, http.StatusOK, map[string]string{"status": "reserved"})
	})

	handle(mux, "POST", "/internal/inventory/release", func(w http.ResponseWriter, r *http.Request) {
		var req request
		if !readJSON(w, r, &req) {
			return
		}
		if !req.valid() {
			writeError(w, http.StatusBadRequest, "items must be unique with positive quantities")
			return
		}
		pipe := rdb.TxPipeline()
		for _, l := range req.Items {
			pipe.IncrBy(r.Context(), stockKey(l.ProductID), int64(l.Quantity))
		}
		if _, err := pipe.Exec(r.Context()); err != nil {
			writeError(w, http.StatusServiceUnavailable, "inventory store unavailable")
			return
		}
		writeJSON(w, http.StatusOK, map[string]string{"status": "released"})
	})

	serve(mux, ready)
}
