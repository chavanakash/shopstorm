// platform-dashboard shows how the platform behaves after each deployment:
// rollouts, pods, autoscaling, nodes, traffic, errors and latency.
package main

import (
	"context"
	"embed"
	"io/fs"
	"log"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"
)

//go:embed web
var web embed.FS

const cacheFor = 3 * time.Second

func main() {
	k, err := newKube()
	if err != nil {
		log.Fatal(err)
	}
	c := &collector{
		kube:      k,
		prom:      &prom{env("PROMETHEUS_URL", "http://prometheus.monitoring.svc"), &http.Client{Timeout: 5 * time.Second}},
		namespace: env("WATCH_NAMESPACE", "shop"),
	}

	mux := http.NewServeMux()
	static, _ := fs.Sub(web, "web")
	mux.Handle("GET /", http.FileServerFS(static))
	handle(mux, "GET", "/api/overview", func(w http.ResponseWriter, r *http.Request) {
		o, err := c.overview(r.Context())
		if err != nil {
			log.Print(err)
			writeError(w, http.StatusBadGateway, "cannot read the Kubernetes API")
			return
		}
		writeJSON(w, http.StatusOK, o)
	})
	handle(mux, "GET", "/api/history", func(w http.ResponseWriter, r *http.Request) {
		minutes, err := strconv.Atoi(r.URL.Query().Get("minutes"))
		if err != nil || minutes < 5 || minutes > 360 {
			minutes = 30
		}
		writeJSON(w, http.StatusOK, c.history(r.Context(), minutes))
	})
	serve(mux, func(context.Context) error { return nil })
}

type collector struct {
	kube      *kube
	prom      *prom
	namespace string

	mu     sync.Mutex
	cached *overview
	at     time.Time
}

// overview caches briefly, so many open browsers cost one API read.
func (c *collector) overview(ctx context.Context) (*overview, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.cached != nil && time.Since(c.at) < cacheFor {
		return c.cached, nil
	}
	o, err := c.collect(ctx)
	if err != nil {
		return nil, err
	}
	c.cached, c.at = o, time.Now()
	return o, nil
}

func (c *collector) collect(ctx context.Context) (*overview, error) {
	var in rawState
	ns := "/namespaces/" + c.namespace
	required := map[string]any{
		"/api/v1/nodes":                       &in.Nodes,
		"/api/v1/pods":                        &in.Pods,
		"/apis/apps/v1" + ns + "/deployments": &in.Deployments,
		"/apis/autoscaling/v2" + ns + "/horizontalpodautoscalers": &in.HPAs,
	}
	optional := map[string]any{ // the page still works while these are starting
		"/apis/metrics.k8s.io/v1beta1/nodes": &in.NodeMetrics,
		"/api/v1" + ns + "/events":           &in.Events,
	}

	var wg sync.WaitGroup
	errs := make(chan error, len(required))
	for path, out := range required {
		wg.Go(func() {
			if err := c.kube.get(ctx, path, out); err != nil {
				errs <- err
			}
		})
	}
	for path, out := range optional {
		wg.Go(func() {
			if err := c.kube.get(ctx, path, out); err != nil {
				log.Print(err)
			}
		})
	}
	traffic, promOK := map[string]map[string]float64{}, true
	var tmu sync.Mutex
	for name, q := range c.serviceQueries() {
		wg.Go(func() {
			rows, err := c.prom.query(ctx, "/api/v1/query", url.Values{"query": {q}})
			tmu.Lock()
			defer tmu.Unlock()
			if err != nil {
				promOK = false
				return
			}
			traffic[name] = map[string]float64{}
			for _, r := range rows {
				if v, ok := number(r.Value[1]); ok {
					traffic[name][r.Metric["app_kubernetes_io_name"]] = v
				}
			}
		})
	}
	wg.Wait()
	select {
	case err := <-errs:
		return nil, err
	default:
	}
	return summarize(in, traffic, promOK, c.namespace, time.Now()), nil
}

func (c *collector) selector() string { return `{namespace="` + c.namespace + `"}` }

func (c *collector) serviceQueries() map[string]string {
	const by = "app_kubernetes_io_name"
	sel := c.selector()
	errSel := strings.TrimSuffix(sel, "}") + `,status=~"5.."}`
	total := "sum by(" + by + ")(rate(http_request_duration_seconds_count" + sel + "[1m]))"
	return map[string]string{
		"rps":    total,
		"errors": "sum by(" + by + ")(rate(http_request_duration_seconds_count" + errSel + "[1m])) / " + total,
		"p95":    "histogram_quantile(0.95, sum by(" + by + ",le)(rate(http_request_duration_seconds_bucket" + sel + "[1m])))",
	}
}

type point struct {
	T int64   `json:"t"`
	V float64 `json:"v"`
}

func (c *collector) history(ctx context.Context, minutes int) map[string][]point {
	sel := c.selector()
	queries := map[string]string{
		"nodes": "count(kube_node_info)",
		"pods":  "sum(kube_deployment_status_replicas_ready" + sel + ")",
		"rps":   "sum(rate(http_request_duration_seconds_count" + sel + "[1m]))",
		"p95":   "1000 * histogram_quantile(0.95, sum by(le)(rate(http_request_duration_seconds_bucket" + sel + "[1m])))",
	}
	now := time.Now().Unix()
	step := max(15, minutes*60/240)
	out := map[string][]point{}
	var mu sync.Mutex
	var wg sync.WaitGroup
	for name, q := range queries {
		wg.Go(func() {
			rows, err := c.prom.query(ctx, "/api/v1/query_range", url.Values{
				"query": {q}, "step": {strconv.Itoa(step)},
				"start": {strconv.FormatInt(now-int64(minutes*60), 10)}, "end": {strconv.FormatInt(now, 10)},
			})
			points := []point{}
			if err != nil {
				log.Print(err)
			} else if len(rows) > 0 {
				for _, v := range rows[0].Values {
					t, _ := v[0].(float64)
					if f, ok := number(v[1]); ok {
						points = append(points, point{int64(t), f})
					}
				}
			}
			mu.Lock()
			out[name] = points
			mu.Unlock()
		})
	}
	wg.Wait()
	return out
}
