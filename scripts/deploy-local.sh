#!/usr/bin/env bash
# Builds images on this machine and deploys them directly, without GitHub,
# Docker Hub or ArgoCD. For trying a change before pushing it.
#   scripts/deploy-local.sh                 everything
#   scripts/deploy-local.sh cart-service    rebuild only the named services
source "$(dirname "$0")/lib.sh"

names=("$@")
[ $# -gt 0 ] || while read -r s; do names+=("$s"); done < <(services)
if kubectl -n argocd get application root >/dev/null 2>&1; then
  die "ArgoCD manages this cluster and would undo a local deploy. Push to main instead."
fi

tag="local-$(date +%Y%m%d%H%M%S)"
tags_file="$ROOT/.cluster/local-tags.yaml"
"$ROOT/scripts/generate-dockerfiles.sh" "${names[@]}"
args=()
for name in "${names[@]}"; do # one at a time, to keep memory use low
  log "Building $name"
  image="localhost:$REGISTRY_PORT/shopstorm-$name:$tag"
  docker buildx build --builder "$(docker context show)" --quiet --load -t "$image" "$ROOT/services/$name" >/dev/null
  docker push --quiet "$image" >/dev/null
  args+=(--set-string "services.$name.tag=$tag")
done

"$ROOT/scripts/cluster.sh" secrets
log "Installing charts"
if ! helm -n ingress status ingress >/dev/null 2>&1; then
  helm dependency build "$ROOT/helm/ingress" --skip-refresh >/dev/null 2>&1 || helm dependency update "$ROOT/helm/ingress" >/dev/null
fi
helm upgrade --install ingress "$ROOT/helm/ingress" -n ingress --create-namespace --wait --timeout 5m >/dev/null
# Keep the tags of services that were not rebuilt.
helm -n shop get values shop -o yaml > "$tags_file" 2>/dev/null || echo '{}' > "$tags_file"
helm upgrade --install shop "$ROOT/helm/shop" -n shop -f "$ROOT/helm/shop/image-tags.yaml" -f "$tags_file" \
  --set image.registry="$CLUSTER-registry:5000" "${args[@]}" --wait --timeout 8m >/dev/null
if [ "${SKIP_MONITORING:-}" != 1 ]; then
  [ -d "$ROOT/helm/monitoring/charts" ] || helm dependency update "$ROOT/helm/monitoring" >/dev/null
  helm upgrade --install monitoring "$ROOT/helm/monitoring" -n monitoring --wait --timeout 8m >/dev/null
fi
log "Shop: http://shop.localhost:$HTTP_PORT   Platform: http://platform.localhost:$HTTP_PORT"
