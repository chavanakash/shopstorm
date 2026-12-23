.DEFAULT_GOAL := help
SHELL := /bin/bash
KUBE := KUBECONFIG=.cluster/kubeconfig kubectl

help: ## Show this help
	@awk -F ':.*## ' '/^[a-z-]+:.*## / { printf "  %-14s %s\n", $$1, $$2 }' $(MAKEFILE_LIST)
preflight: ## Check that this machine can run the platform
	@scripts/preflight.sh
cluster: ## Create the Kubernetes cluster
	@scripts/cluster.sh up
gitops: ## Install ArgoCD and deploy from GitHub
	@scripts/deploy-gitops.sh
local: ## Build and deploy from this folder, without GitHub (S=cart-service for one)
	@scripts/deploy-local.sh $(S)
dockerfiles: ## Generate the Dockerfiles
	@scripts/generate-dockerfiles.sh
black-friday: ## Run the load test with node autoscaling (PEAK=40 MINUTES=6)
	@scripts/black-friday.sh
status: ## Show nodes, pods, autoscalers and ArgoCD apps
	@$(KUBE) get nodes -L pool,autoscaled; echo; $(KUBE) -n shop get pods -o wide; echo; $(KUBE) -n shop get hpa; echo; $(KUBE) -n argocd get applications 2>/dev/null || true
passwords: ## Print the shop owner, Grafana and ArgoCD logins
	@scripts/cluster.sh passwords
down: ## Delete the cluster and all its data
	@scripts/cluster.sh down

.PHONY: help preflight cluster gitops local dockerfiles black-friday status passwords down
