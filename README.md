# ShopStorm

A Black Friday shop made of 10 microservices in 5 languages, built to practise DevOps on one laptop: generated
Dockerfiles, selective CI, Helm, ArgoCD, pod and node autoscaling, Prometheus and Grafana. No cloud account is needed.

## Architecture

```
Browser ──> load balancer (k3s ServiceLB) ──> NGINX Ingress Controller
                                                 │
 WEB TIER    storefront ─────────────────────────┤
 APP TIER    product · user · cart · inventory · order · payment · recommendation · notification
 DATA TIER   PostgreSQL · Redis        (a NetworkPolicy admits only the app tier)

 PLATFORM    platform-dashboard · Prometheus · Grafana · node-exporter · kube-state-metrics · ArgoCD
```

| Service | Language | Role | Store |
|---|---|---|---|
| storefront | HTML/JS on NGINX | Web page | – |
| product-service | Node.js | Catalog | PostgreSQL |
| user-service | Node.js | Guest profiles (no login) | PostgreSQL |
| cart-service | Go | Carts | Redis |
| inventory-service | Go | Atomic stock reservation | Redis |
| order-service | Java | Checkout | PostgreSQL |
| payment-service | Python | Simulated payments, 1% declined | – |
| recommendation-service | Python | Similar products | – |
| notification-service | .NET | Order messages | Redis |
| platform-dashboard | Go | Rollouts, pods, nodes, traffic, latency | – |

## Requirements

- Docker with **8 GB of memory**, and few other heavy apps or VMs open (16 GB machine)
- `kubectl`, `helm`, `python3`. k3d is downloaded into `.cluster/` automatically.

`make preflight` checks all of this and changes nothing.

## Try it locally

```sh
make cluster        # 1 system node + 2 workers
make local          # build and deploy from this folder
make black-friday   # load test; watch the platform page
make down           # delete everything
```

| Page | Address |
|---|---|
| Shop | http://shop.localhost:8080 |
| Platform dashboard | http://platform.localhost:8080 |
| Grafana | http://grafana.localhost:8080 |
| ArgoCD (GitOps only) | http://argocd.localhost:8080 |

`make passwords` prints the generated Grafana and ArgoCD logins.

## Deploy with GitOps

1. Push this folder to a **public** GitHub repository, `chavanakash/shopstorm`. If you use another name, change `repoURL` in `gitops/`.
2. On Docker Hub, create an access token with read and write scope. In the GitHub repository, add it under
   Settings > Secrets and variables > Actions as `DOCKERHUB_TOKEN`.
3. In Actions, run **CI** with `all`. It pushes the images. Then run **CD**, which commits their tags to `helm/shop/image-tags.yaml`.
4. `git pull`, then `make cluster` and `make gitops`. ArgoCD also takes over a cluster that was set up with `make local`.

From then on, a release looks like this:

```
CI  (ci.yaml)  run by hand ─> find changed services ─> test, build and push only those
CD  (cd.yaml)  run by hand ─> check the images exist ─> commit the new tags
ArgoCD         sees the commit ─> rolling update in the cluster
```

Both workflows are started by hand, in the Actions tab:

1. **CI**: choose `changed` (the default), one service, `all`, or type a comma-separated list.
2. **CD**: choose `last-build` (the default) to release everything the latest CI run built, or one service.

With `changed`, a service is rebuilt when its folder, or its language's Dockerfile template, differs from its live version.
To roll back, run **CD** with the service and an earlier image tag, or revert the "Deploy …" commit.

## How scaling works

- **Pods:** a HorizontalPodAutoscaler per service adds pods when CPU passes 60% of the request.
- **Nodes:** each worker offers only 800m CPU. When pods no longer fit, `scripts/node_autoscaler.py` adds a k3d node, up to
  4 workers, and removes it after the peak. It follows the same rules as a cloud cluster autoscaler, but runs on your
  machine while `make black-friday` is running. On a cloud, replace it with Karpenter or the provider's auto mode.
- **Releases:** rolling updates with `maxSurge: 1` and `maxUnavailable: 0`, so a new pod is ready before an old one stops.

All nodes share one laptop. Extra nodes demonstrate scheduling and scaling; they do not add real computing power.

## Monitoring

- **Platform dashboard:** rollout state and version of each service, pods, HPA, traffic, errors, p95 latency, nodes, scaling events.
- **Grafana:** *Services* (traffic, errors, p95/p99 latency by service and route), *Pods, autoscaling and nodes*, *System metrics*.
- **Alerts** (Prometheus): high error rate, high latency, a service at its maximum size, restarting pods. They are not sent anywhere.

node-exporter runs as a DaemonSet and covers new nodes automatically. k3d nodes are containers on one VM, so its CPU, memory
and disk figures describe the whole VM, not a single node.

## Add a service

1. Create `services/<name>/`. The language is detected from `go.mod`, `package.json`, `pom.xml`, `requirements.txt`, `*.csproj` or `index.html`.
2. Listen on 8080 and serve `/healthz`, `/readyz` and `/metrics` (with the `http_request_duration_seconds` histogram).
3. Add it to `helm/shop/values.yaml`, `helm/shop/image-tags.yaml` and the options in `.github/workflows/ci.yaml`.

## Layout

```
services/            one folder per service
docker/templates/    one multi-stage Dockerfile template per language
helm/                shop, ingress and monitoring charts
gitops/              ArgoCD applications
load-test/           k6 Black Friday scenario
scripts/             cluster, deploy, autoscaler and CI helpers
```

## Limits of the demo

There is no login, TLS or real payment. Redis and Prometheus lose their data when their pod restarts. PostgreSQL has one
replica and no backup.
