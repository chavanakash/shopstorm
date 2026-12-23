// cart-service keeps one Redis hash per user: product id -> quantity.
package main

import (
	"context"
	"log"
	"net/http"
	"regexp"
	"sort"
	"strconv"
	"time"

	"github.com/redis/go-redis/v9"
)

const (
	cartTTL     = 24 * time.Hour
	maxQuantity = 20
)

var validID = regexp.MustCompile(`^[1-9]\d{0,8}$`)

type item struct {
	ProductID int `json:"productId"`
	Quantity  int `json:"quantity"`
}

func (i item) valid() bool {
	return i.ProductID > 0 && i.Quantity > 0 && i.Quantity <= maxQuantity
}

func toItems(hash map[string]string) []item {
	items := make([]item, 0, len(hash))
	for k, v := range hash {
		id, err1 := strconv.Atoi(k)
		qty, err2 := strconv.Atoi(v)
		if err1 == nil && err2 == nil {
			items = append(items, item{id, qty})
		}
	}
	sort.Slice(items, func(a, b int) bool { return items[a].ProductID < items[b].ProductID })
	return items
}

func main() {
	rdb := redis.NewClient(&redis.Options{Addr: env("REDIS_ADDR", "localhost:6379"), PoolSize: 20})
	key := []byte(env("AUTH_KEY", ""))
	if len(key) == 0 {
		log.Fatal("AUTH_KEY is not set")
	}
	mux := http.NewServeMux()
	const route = "/api/cart/{userId}"

	withUser := func(h func(http.ResponseWriter, *http.Request, string)) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			id := r.PathValue("userId")
			if !validID.MatchString(id) {
				writeError(w, http.StatusBadRequest, "invalid user id")
				return
			}
			s, ok := sessionFrom(r, key)
			if !ok {
				writeError(w, http.StatusUnauthorized, "not signed in")
				return
			}
			if strconv.Itoa(s.UserID) != id {
				writeError(w, http.StatusForbidden, "this is not your cart")
				return
			}
			h(w, r, "cart:"+id)
		}
	}

	handle(mux, "GET", route, withUser(func(w http.ResponseWriter, r *http.Request, key string) {
		hash, err := rdb.HGetAll(r.Context(), key).Result()
		if err != nil {
			writeError(w, http.StatusServiceUnavailable, "cart store unavailable")
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"items": toItems(hash)})
	}))

	handle(mux, "POST", route, withUser(func(w http.ResponseWriter, r *http.Request, key string) {
		var it item
		if !readJSON(w, r, &it) {
			return
		}
		if !it.valid() {
			writeError(w, http.StatusBadRequest, "productId and a quantity of 1-20 are required")
			return
		}
		pipe := rdb.TxPipeline()
		pipe.HIncrBy(r.Context(), key, strconv.Itoa(it.ProductID), int64(it.Quantity))
		pipe.Expire(r.Context(), key, cartTTL)
		if _, err := pipe.Exec(r.Context()); err != nil {
			writeError(w, http.StatusServiceUnavailable, "cart store unavailable")
			return
		}
		writeJSON(w, http.StatusOK, map[string]string{"status": "added"})
	}))

	handle(mux, "DELETE", route, withUser(func(w http.ResponseWriter, r *http.Request, key string) {
		if err := rdb.Del(r.Context(), key).Err(); err != nil {
			writeError(w, http.StatusServiceUnavailable, "cart store unavailable")
			return
		}
		writeJSON(w, http.StatusOK, map[string]string{"status": "cleared"})
	}))

	serve(mux, func(ctx context.Context) error { return rdb.Ping(ctx).Err() })
}
