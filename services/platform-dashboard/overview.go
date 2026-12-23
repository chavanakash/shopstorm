package main

import (
	"sort"
	"strings"
	"time"
)

type meta struct {
	Name       string            `json:"name"`
	Labels     map[string]string `json:"labels"`
	Created    time.Time         `json:"creationTimestamp"`
	Deleted    *time.Time        `json:"deletionTimestamp"`
	Generation int64             `json:"generation"`
	Namespace  string            `json:"namespace"`
}

type condition struct {
	Type   string `json:"type"`
	Status string `json:"status"`
}

type list[T any] struct {
	Items []T `json:"items"`
}

type node struct {
	Metadata meta `json:"metadata"`
	Status   struct {
		Allocatable map[string]string `json:"allocatable"`
		Conditions  []condition       `json:"conditions"`
	} `json:"status"`
}

type pod struct {
	Metadata meta `json:"metadata"`
	Spec     struct {
		NodeName string `json:"nodeName"`
	} `json:"spec"`
	Status struct {
		Phase      string      `json:"phase"`
		Conditions []condition `json:"conditions"`
		Containers []struct {
			RestartCount int `json:"restartCount"`
		} `json:"containerStatuses"`
	} `json:"status"`
}

type deployment struct {
	Metadata meta `json:"metadata"`
	Spec     struct {
		Replicas int `json:"replicas"`
		Template struct {
			Spec struct {
				Containers []struct {
					Image string `json:"image"`
				} `json:"containers"`
			} `json:"spec"`
		} `json:"template"`
	} `json:"spec"`
	Status struct {
		ObservedGeneration int64       `json:"observedGeneration"`
		Replicas           int         `json:"replicas"`
		Updated            int         `json:"updatedReplicas"`
		Ready              int         `json:"readyReplicas"`
		Available          int         `json:"availableReplicas"`
		Conditions         []condition `json:"conditions"`
	} `json:"status"`
}

type hpa struct {
	Metadata meta `json:"metadata"`
	Spec     struct {
		Min     int `json:"minReplicas"`
		Max     int `json:"maxReplicas"`
		Metrics []struct {
			Resource struct {
				Target struct {
					AverageUtilization int `json:"averageUtilization"`
				} `json:"target"`
			} `json:"resource"`
		} `json:"metrics"`
	} `json:"spec"`
	Status struct {
		Metrics []struct {
			Resource struct {
				Current struct {
					AverageUtilization *int `json:"averageUtilization"`
				} `json:"current"`
			} `json:"resource"`
		} `json:"currentMetrics"`
	} `json:"status"`
}

type event struct {
	Reason   string    `json:"reason"`
	Message  string    `json:"message"`
	Last     time.Time `json:"lastTimestamp"`
	Involved struct {
		Name string `json:"name"`
	} `json:"involvedObject"`
}

type rawState struct {
	Nodes       list[node]
	Pods        list[pod]
	Deployments list[deployment]
	HPAs        list[hpa]
	Events      list[event]
	NodeMetrics list[struct {
		Metadata meta              `json:"metadata"`
		Usage    map[string]string `json:"usage"`
	}]
}

type nodeView struct {
	Name        string  `json:"name"`
	Pool        string  `json:"pool"`
	Autoscaled  bool    `json:"autoscaled"`
	Ready       bool    `json:"ready"`
	Pods        int     `json:"pods"`
	CPUUsed     float64 `json:"cpuUsed"`
	CPUTotal    float64 `json:"cpuTotal"`
	MemoryUsed  float64 `json:"memoryUsed"`
	MemoryTotal float64 `json:"memoryTotal"`
	AgeSeconds  int64   `json:"ageSeconds"`
}

type serviceView struct {
	Name      string   `json:"name"`
	Version   string   `json:"version"`
	Rollout   string   `json:"rollout"` // healthy, rolling, starting, down or failed
	Ready     int      `json:"ready"`
	Desired   int      `json:"desired"`
	Pending   int      `json:"pending"`
	Restarts  int      `json:"restarts"`
	Min       int      `json:"min"`
	Max       int      `json:"max"`
	CPU       *int     `json:"cpu"`
	CPUTarget int      `json:"cpuTarget"`
	RPS       *float64 `json:"rps"`
	ErrorRate *float64 `json:"errorRate"`
	P95       *float64 `json:"p95"`
}

type eventView struct {
	Time    time.Time `json:"time"`
	Reason  string    `json:"reason"`
	Object  string    `json:"object"`
	Message string    `json:"message"`
}

type overview struct {
	GeneratedAt  time.Time     `json:"generatedAt"`
	PrometheusOK bool          `json:"prometheusOk"`
	Nodes        []nodeView    `json:"nodes"`
	Services     []serviceView `json:"services"`
	Events       []eventView   `json:"events"`
}

func isTrue(conds []condition, kind string) bool {
	for _, c := range conds {
		if c.Type == kind {
			return c.Status == "True"
		}
	}
	return false
}

func rolloutState(d deployment) string {
	for _, c := range d.Status.Conditions {
		if c.Type == "Progressing" && c.Status == "False" {
			return "failed"
		}
	}
	s := d.Status
	switch {
	case s.ObservedGeneration < d.Metadata.Generation || s.Updated < d.Spec.Replicas || s.Replicas > s.Updated:
		return "rolling"
	case s.Available == 0 && d.Spec.Replicas > 0:
		return "down"
	case s.Available < d.Spec.Replicas:
		return "starting" // scaling up, or replacing a lost pod
	}
	return "healthy"
}

func imageTag(image string) string {
	image, _, _ = strings.Cut(image, "@")
	if i := strings.LastIndex(image, ":"); i > strings.LastIndex(image, "/") {
		return image[i+1:]
	}
	return "latest"
}

func lookup(m map[string]float64, key string) *float64 {
	if v, ok := m[key]; ok {
		return &v
	}
	return nil
}

func summarize(in rawState, traffic map[string]map[string]float64, promOK bool, namespace string, now time.Time) *overview {
	out := &overview{GeneratedAt: now, PrometheusOK: promOK, Nodes: []nodeView{}, Services: []serviceView{}, Events: []eventView{}}

	usage := map[string]map[string]string{}
	for _, m := range in.NodeMetrics.Items {
		usage[m.Metadata.Name] = m.Usage
	}
	podsOnNode, pending, restarts := map[string]int{}, map[string]int{}, map[string]int{}
	for _, p := range in.Pods.Items {
		if p.Status.Phase == "Succeeded" || p.Status.Phase == "Failed" {
			continue
		}
		if p.Spec.NodeName != "" {
			podsOnNode[p.Spec.NodeName]++
		}
		if p.Metadata.Namespace != namespace {
			continue
		}
		name := p.Metadata.Labels["app.kubernetes.io/name"]
		if p.Status.Phase == "Pending" {
			pending[name]++
		}
		for _, c := range p.Status.Containers {
			restarts[name] += c.RestartCount
		}
	}

	for _, n := range in.Nodes.Items {
		u := usage[n.Metadata.Name]
		out.Nodes = append(out.Nodes, nodeView{
			Name: n.Metadata.Name, Pool: n.Metadata.Labels["pool"],
			Autoscaled: n.Metadata.Labels["autoscaled"] == "true",
			Ready:      isTrue(n.Status.Conditions, "Ready"), Pods: podsOnNode[n.Metadata.Name],
			CPUUsed: quantity(u["cpu"]), CPUTotal: quantity(n.Status.Allocatable["cpu"]),
			MemoryUsed: quantity(u["memory"]), MemoryTotal: quantity(n.Status.Allocatable["memory"]),
			AgeSeconds: int64(now.Sub(n.Metadata.Created).Seconds()),
		})
	}
	sort.Slice(out.Nodes, func(a, b int) bool { return out.Nodes[a].AgeSeconds > out.Nodes[b].AgeSeconds })

	hpas := map[string]hpa{}
	for _, h := range in.HPAs.Items {
		hpas[h.Metadata.Name] = h
	}
	for _, d := range in.Deployments.Items {
		name := d.Metadata.Name
		v := serviceView{
			Name: name, Rollout: rolloutState(d), Ready: d.Status.Ready, Desired: d.Spec.Replicas,
			Pending: pending[name], Restarts: restarts[name], Min: d.Spec.Replicas, Max: d.Spec.Replicas,
			RPS: lookup(traffic["rps"], name), ErrorRate: lookup(traffic["errors"], name), P95: lookup(traffic["p95"], name),
		}
		// No 5xx series at all means no errors, provided there is traffic data.
		if v.RPS != nil && v.ErrorRate == nil {
			v.ErrorRate = new(float64)
		}
		if cs := d.Spec.Template.Spec.Containers; len(cs) > 0 {
			v.Version = imageTag(cs[0].Image)
		}
		if h, ok := hpas[name]; ok {
			v.Min, v.Max = h.Spec.Min, h.Spec.Max
			if len(h.Spec.Metrics) > 0 {
				v.CPUTarget = h.Spec.Metrics[0].Resource.Target.AverageUtilization
			}
			if len(h.Status.Metrics) > 0 {
				v.CPU = h.Status.Metrics[0].Resource.Current.AverageUtilization
			}
		}
		out.Services = append(out.Services, v)
	}
	sort.Slice(out.Services, func(a, b int) bool { return out.Services[a].Name < out.Services[b].Name })

	interesting := map[string]bool{"SuccessfulRescale": true, "FailedScheduling": true, "BackOff": true, "Unhealthy": true, "Failed": true}
	for _, e := range in.Events.Items {
		if interesting[e.Reason] && !e.Last.IsZero() {
			out.Events = append(out.Events, eventView{e.Last, e.Reason, e.Involved.Name, e.Message})
		}
	}
	sort.Slice(out.Events, func(a, b int) bool { return out.Events[a].Time.After(out.Events[b].Time) })
	if len(out.Events) > 15 {
		out.Events = out.Events[:15]
	}
	return out
}
