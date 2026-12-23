#!/usr/bin/env bash
# Manages the local Kubernetes cluster (k3s nodes running in Docker).
#   scripts/cluster.sh up | down | secrets | passwords
source "$(dirname "$0")/lib.sh"

install_k3d() {
  command -v k3d >/dev/null && return
  log "Downloading k3d $K3D_VERSION into .cluster/bin"
  mkdir -p "$ROOT/.cluster/bin"
  local os arch; os="$(uname | tr '[:upper:]' '[:lower:]')"; arch="$(uname -m)"
  [ "$arch" = x86_64 ] && arch=amd64; [ "$arch" = aarch64 ] && arch=arm64
  curl -fsSL -o "$ROOT/.cluster/bin/k3d" "https://github.com/k3d-io/k3d/releases/download/$K3D_VERSION/k3d-$os-$arch"
  chmod +x "$ROOT/.cluster/bin/k3d"
}

# Creates a secret once, with a random password. Existing secrets are kept.
ensure_secret() { # namespace name username [extra literal]
  kubectl create namespace "$1" --dry-run=client -o yaml | kubectl apply -f - >/dev/null
  kubectl -n "$1" get secret "$2" >/dev/null 2>&1 && return
  kubectl -n "$1" create secret generic "$2" --from-literal=username="$3" \
    --from-literal=password="$(openssl rand -hex 16)" ${4:+--from-literal="$4"}
}

up() {
  "$ROOT/scripts/preflight.sh"
  install_k3d
  mkdir -p "$ROOT/.cluster"
  if ! k3d cluster get "$CLUSTER" >/dev/null 2>&1; then
    log "Creating the cluster: 1 system node and $MIN_WORKERS workers"
    k3d cluster create "$CLUSTER" --image "$K3S_IMAGE" --servers 1 --agents "$MIN_WORKERS" \
      --registry-create "$CLUSTER-registry:127.0.0.1:$REGISTRY_PORT" \
      --port "127.0.0.1:$HTTP_PORT:80@loadbalancer" \
      --k3s-arg "--disable=traefik@server:*" \
      --k3s-arg "$(worker_reservation)@agent:*" \
      --k3s-node-label "pool=system@server:*" --k3s-node-label "pool=apps@agent:*" \
      --kubeconfig-update-default=false --kubeconfig-switch-context=false --wait --timeout 300s
  fi
  k3d kubeconfig get "$CLUSTER" > "$KUBECONFIG"
  chmod 600 "$KUBECONFIG"
  secrets
  kubectl get nodes -L pool
}

# Safe to repeat: secrets that exist are left alone.
secrets() {
  ensure_secret shop postgres-credentials shop database=shop
  ensure_secret shop auth-key session
  ensure_secret shop owner-account owner@shopstorm.example
  ensure_secret monitoring grafana-admin admin
}

passwords() {
  show() { kubectl -n "$1" get secret "$2" -o "jsonpath={.data.$3}" 2>/dev/null | base64 -d; }
  echo "Owner    http://shop.localhost:$HTTP_PORT/owner  $(show shop owner-account username) / $(show shop owner-account password)"
  echo "Grafana  http://grafana.localhost:$HTTP_PORT  admin / $(show monitoring grafana-admin password)"
  echo "ArgoCD   http://argocd.localhost:$HTTP_PORT   admin / $(show argocd argocd-initial-admin-secret password)"
}

case "${1:-}" in
  up) up ;;
  down) install_k3d; k3d cluster delete "$CLUSTER"; rm -f "$KUBECONFIG" ;;
  secrets) secrets ;;
  passwords) passwords ;;
  *) die "usage: $0 up|down|secrets|passwords" ;;
esac
