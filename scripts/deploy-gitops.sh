#!/usr/bin/env bash
# Installs ArgoCD and hands the cluster over to git.
source "$(dirname "$0")/lib.sh"

grep -q 'tag: "none"' "$ROOT/helm/shop/image-tags.yaml" &&
  warn "Some services have no image yet. Run the CI workflow with 'all' first, then git pull."
"$ROOT/scripts/cluster.sh" secrets
log "Installing ArgoCD"
helm upgrade --install argocd argo-cd --version 10.20.13 --repo https://argoproj.github.io/argo-helm \
  -n argocd --create-namespace -f "$ROOT/gitops/argocd-values.yaml" --wait --timeout 8m >/dev/null
kubectl apply -f "$ROOT/gitops/root.yaml"
log "ArgoCD is syncing. Follow it with: make status"
"$ROOT/scripts/cluster.sh" passwords
