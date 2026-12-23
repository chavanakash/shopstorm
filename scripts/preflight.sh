#!/usr/bin/env bash
# Checks whether this machine can run the platform. Changes nothing.
source "$(dirname "$0")/lib.sh"
failed=0
ok()   { printf '  ok    %s\n' "$*"; }
bad()  { printf '  FAIL  %s\n' "$*"; failed=1; }
note() { printf '  warn  %s\n' "$*"; }

for tool in docker kubectl helm python3 curl; do
  if command -v "$tool" >/dev/null; then ok "$tool is installed"; else bad "$tool is not installed"; fi
done
docker info >/dev/null 2>&1 || { bad "Docker is not running"; exit 1; }

read -r cpus mem < <(docker info --format '{{.NCPU}} {{.MemTotal}}')
mem=$((mem / 1048576))
if [ "$cpus" -ge 4 ]; then ok "Docker has $cpus CPUs"; else bad "Docker has $cpus CPUs, needs at least 4"; fi
# Docker reports slightly less than its configured limit.
if [ "$mem" -ge 7400 ]; then ok "Docker has ${mem} MiB of memory"
else bad "Docker has ${mem} MiB of memory, needs 8 GB (Docker Desktop > Settings > Resources)"; fi

if [ "$(uname)" = Darwin ]; then
  swap="$(sysctl -n vm.swapusage | awk '{print int($6)}')"
  if [ "$swap" -lt 6000 ]; then ok "macOS swap in use: ${swap} MB"
  else bad "macOS already uses ${swap} MB of swap; close apps and VMs, or restart"; fi
  if command -v limactl >/dev/null; then
    vms="$(limactl list 2>/dev/null | awk '$2 == "Running" { printf "%s ", $1 }')"
    [ -z "$vms" ] || note "Lima VMs are also using memory: $vms"
  fi
fi
free_gb="$(df -g "$ROOT" 2>/dev/null | awk 'NR == 2 { print $4 }')"
if [ "${free_gb:-0}" -ge 25 ]; then ok "${free_gb} GB of disk is free"; else bad "less than 25 GB of disk is free"; fi

if [ "$failed" = 0 ]; then log "Ready."
elif [ "${FORCE:-}" = 1 ]; then warn "Continuing because FORCE=1."
else die "Fix the failures above, or set FORCE=1 to continue anyway."; fi
