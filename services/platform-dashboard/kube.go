package main

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"
)

const saDir = "/var/run/secrets/kubernetes.io/serviceaccount/"

// kube is a minimal read-only Kubernetes API client. In the cluster it uses
// the pod's service account; locally, point KUBE_API_URL at `kubectl proxy`.
type kube struct {
	base string
	http *http.Client
}

func newKube() (*kube, error) {
	if u := os.Getenv("KUBE_API_URL"); u != "" {
		return &kube{u, &http.Client{Timeout: 5 * time.Second}}, nil
	}
	ca, err := os.ReadFile(saDir + "ca.crt")
	if err != nil {
		return nil, err
	}
	pool := x509.NewCertPool()
	pool.AppendCertsFromPEM(ca)
	return &kube{"https://kubernetes.default.svc", &http.Client{
		Timeout:   5 * time.Second,
		Transport: &http.Transport{TLSClientConfig: &tls.Config{RootCAs: pool, MinVersion: tls.VersionTLS12}},
	}}, nil
}

func (k *kube) get(ctx context.Context, path string, out any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, k.base+path, nil)
	if err != nil {
		return err
	}
	// The token is rotated by the kubelet, so read it on every call.
	if token, err := os.ReadFile(saDir + "token"); err == nil {
		req.Header.Set("Authorization", "Bearer "+strings.TrimSpace(string(token)))
	}
	return fetch(k.http, req, out)
}

func fetch(c *http.Client, req *http.Request, out any) error {
	res, err := c.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("%s: %s", req.URL.Path, res.Status)
	}
	return json.NewDecoder(res.Body).Decode(out)
}

// prom runs PromQL queries.
type prom struct {
	base string
	http *http.Client
}

type sample struct {
	Metric map[string]string `json:"metric"`
	Value  [2]any            `json:"value"`
	Values [][2]any          `json:"values"`
}

func (p *prom) query(ctx context.Context, path string, params url.Values) ([]sample, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, p.base+path+"?"+params.Encode(), nil)
	if err != nil {
		return nil, err
	}
	var body struct {
		Data struct {
			Result []sample `json:"result"`
		} `json:"data"`
	}
	if err := fetch(p.http, req, &body); err != nil {
		return nil, err
	}
	return body.Data.Result, nil
}

// number converts a Prometheus string value; NaN and Inf become "no value".
func number(v any) (float64, bool) {
	s, _ := v.(string)
	f, err := strconv.ParseFloat(s, 64)
	return f, err == nil && f == f && f < 1e300 && f > -1e300
}

// quantity parses the Kubernetes quantities used for CPU and memory.
func quantity(s string) float64 {
	units := []struct {
		suffix string
		mult   float64
	}{{"Ki", 1 << 10}, {"Mi", 1 << 20}, {"Gi", 1 << 30}, {"n", 1e-9}, {"u", 1e-6}, {"m", 1e-3}, {"k", 1e3}, {"M", 1e6}, {"G", 1e9}}
	mult := 1.0
	for _, u := range units {
		if strings.HasSuffix(s, u.suffix) {
			s, mult = strings.TrimSuffix(s, u.suffix), u.mult
			break
		}
	}
	f, _ := strconv.ParseFloat(s, 64)
	return f * mult
}
