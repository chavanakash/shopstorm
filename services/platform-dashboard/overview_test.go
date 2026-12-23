package main

import (
	"math"
	"testing"
	"time"
)

func TestQuantity(t *testing.T) {
	for in, want := range map[string]float64{"250m": .25, "2": 2, "1536Ki": 1536 * 1024, "1Gi": 1 << 30, "500000000n": .5} {
		if got := quantity(in); math.Abs(got-want) > 1e-9 {
			t.Errorf("quantity(%q) = %v, want %v", in, got, want)
		}
	}
}

func TestImageTag(t *testing.T) {
	for in, want := range map[string]string{"dockerizzz/shopstorm-cart:abc": "abc", "reg:5000/cart": "latest", "reg:5000/cart:v2@sha256:1": "v2"} {
		if got := imageTag(in); got != want {
			t.Errorf("imageTag(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestRolloutState(t *testing.T) {
	var d deployment
	d.Spec.Replicas = 2
	d.Status.Replicas, d.Status.Updated, d.Status.Available = 2, 2, 2
	if got := rolloutState(d); got != "healthy" {
		t.Errorf("got %s, want healthy", got)
	}
	d.Status.Available = 1
	if got := rolloutState(d); got != "starting" {
		t.Errorf("got %s, want starting", got)
	}
	d.Status.Available = 0
	if got := rolloutState(d); got != "down" {
		t.Errorf("got %s, want down", got)
	}
	d.Status.Replicas = 3 // the surge pod of a rolling update
	if got := rolloutState(d); got != "rolling" {
		t.Errorf("got %s, want rolling", got)
	}
	d.Status.Conditions = []condition{{"Progressing", "False"}}
	if got := rolloutState(d); got != "failed" {
		t.Errorf("got %s, want failed", got)
	}
}

func TestSummarizeCountsOnlyWatchedNamespace(t *testing.T) {
	var in rawState
	p := pod{}
	p.Metadata.Labels = map[string]string{"app.kubernetes.io/name": "cart-service"}
	p.Metadata.Namespace, p.Status.Phase = "shop", "Pending"
	other := p
	other.Metadata.Namespace = "elsewhere"
	in.Pods.Items = []pod{p, other}
	d := deployment{}
	d.Metadata.Name = "cart-service"
	in.Deployments.Items = []deployment{d}
	o := summarize(in, nil, false, "shop", time.Now())
	if o.Services[0].Pending != 1 {
		t.Fatalf("pending = %d, want 1", o.Services[0].Pending)
	}
}
