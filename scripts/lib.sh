#!/usr/bin/env bash
# Shared settings and helpers. Source this file; do not run it.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CLUSTER="shopstorm"
K3S_IMAGE="rancher/k3s:v1.35.5-k3s1"
K3D_VERSION="v5.9.0"
REGISTRY_PORT=5050
HTTP_PORT="${HTTP_PORT:-8080}"

# A cluster of ordinary size reports the whole Docker VM as capacity on every
# node, so each worker is limited to a small, realistic slice.
WORKER_CPU_MILLI=800
WORKER_MEMORY_MIB=1200
MIN_WORKERS=2
MAX_WORKERS="${MAX_WORKERS:-4}"

# A project-only kubeconfig: these scripts can never touch another cluster.
export KUBECONFIG="$ROOT/.cluster/kubeconfig"
export PATH="$ROOT/.cluster/bin:$PATH"

log()  { printf '\033[1m==>\033[0m %s\n' "$*"; }
warn() { printf 'WARN: %s\n' "$*" >&2; }
die()  { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

services() { (cd "$ROOT/services" && for d in */; do echo "${d%/}"; done); }

# Decides the language from the files in a service folder.
detect_language() {
  local dir="$ROOT/services/$1"
  if   [ -f "$dir/go.mod" ];           then echo go
  elif [ -f "$dir/package.json" ];     then echo node
  elif [ -f "$dir/pom.xml" ];          then echo java
  elif [ -f "$dir/requirements.txt" ]; then echo python
  elif compgen -G "$dir/*.csproj" >/dev/null; then echo dotnet
  elif [ -f "$dir/index.html" ];       then echo static
  else die "cannot detect the language of '$1'"; fi
}

# Kubelet flags that shrink a worker to WORKER_CPU_MILLI / WORKER_MEMORY_MIB.
worker_reservation() {
  local cpus mem
  read -r cpus mem < <(docker info --format '{{.NCPU}} {{.MemTotal}}')
  echo "--kubelet-arg=system-reserved=cpu=$((cpus * 1000 - WORKER_CPU_MILLI))m,memory=$((mem / 1048576 - WORKER_MEMORY_MIB - 100))Mi"
}
