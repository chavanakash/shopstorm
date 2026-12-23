#!/usr/bin/env bash
# Runs the Black Friday load test with node autoscaling.
#   PEAK=40 MINUTES=6 scripts/black-friday.sh
source "$(dirname "$0")/lib.sh"

kubectl get --raw /readyz >/dev/null 2>&1 || die "the cluster is not running: make cluster"
python3 "$ROOT/scripts/node_autoscaler.py" --cluster "$CLUSTER" --min "$MIN_WORKERS" --max "$MAX_WORKERS" \
  --kubelet-arg="$(worker_reservation)" &
autoscaler=$!
trap 'kill "$autoscaler" 2>/dev/null || true' EXIT

log "Watch it live: http://platform.localhost:$HTTP_PORT"
result=0
docker run --rm --network "k3d-$CLUSTER" --memory 512m --cpus 1.5 -v "$ROOT/load-test:/scripts:ro" \
  -e BASE_URL="http://k3d-$CLUSTER-serverlb" -e HOST_HEADER=shop.localhost \
  -e PEAK="${PEAK:-40}" -e MINUTES="${MINUTES:-6}" \
  grafana/k6:1.4.0 run --quiet /scripts/black-friday.js || result=$?

log "Load has stopped. Extra nodes are removed over the next few minutes; Ctrl-C to stop watching."
for _ in $(seq 60); do
  [ -n "$(kubectl get nodes -l autoscaled=true -o name)" ] || break
  sleep 10
done
kubectl get nodes -L pool; kubectl -n shop get hpa
[ "$result" = 0 ] || die "the load test missed its targets (k6 exit code $result)"
