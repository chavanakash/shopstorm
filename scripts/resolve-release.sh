#!/usr/bin/env bash
# Writes release.json, the services and image tag that CD should release.
#   scripts/resolve-release.sh last-build            everything the latest CI run built
#   scripts/resolve-release.sh cart-service          the latest build of one service
#   scripts/resolve-release.sh cart-service 1a2b3c   an exact tag, to roll back
source "$(dirname "$0")/lib.sh"

service="${1:?service or last-build}" tag="${2:-}"
[ "$service" = last-build ] || services | grep -qxF -- "$service" || die "unknown service: $service"

if [ -n "$tag" ]; then
  [ "$service" != last-build ] || die "choose one service when you enter a tag"
  [[ "$tag" =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$ ]] || die "invalid image tag"
  jq -n --arg s "$service" --arg t "$tag" '{services: [$s], tag: $t}' > release.json
  cat release.json
  exit
fi

limit=30; [ "$service" = last-build ] && limit=1
dir="$(mktemp -d)"
for run in $(gh run list --workflow ci.yaml --branch main --status success --limit "$limit" --json databaseId --jq '.[].databaseId'); do
  gh run download "$run" --name release --dir "$dir/$run" 2>/dev/null || continue
  build="$dir/$run/release.json"
  if [ "$service" = last-build ]; then
    cp "$build" release.json
  elif jq -e --arg s "$service" '.services | index($s)' "$build" >/dev/null; then
    jq --arg s "$service" '.services = [$s]' "$build" > release.json
  else
    continue
  fi
  echo "From CI run $run:"; cat release.json
  exit
done
die "no recent CI build of '$service' was found; run CI first"
