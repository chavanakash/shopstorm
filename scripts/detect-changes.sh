#!/usr/bin/env bash
# Prints the services to build as a JSON array.
#   scripts/detect-changes.sh changed          services changed since their deployed image
#   scripts/detect-changes.sh all              every service
#   scripts/detect-changes.sh cart-service,…   exactly these
#
# "Changed" compares each service with the commit its deployed image was built
# from (the tag in image-tags.yaml), not with the previous push. A failed build
# is therefore picked up again by the next run.
source "$(dirname "$0")/lib.sh"

selection="${1:-changed}"
tags_file="$ROOT/helm/shop/image-tags.yaml"

deployed_tag() { awk -v s="  $1:" '$0 == s { found = 1; next } found && $1 == "tag:" { gsub(/"/, "", $2); print $2; exit }' "$tags_file"; }

has_changed() {
  local tag; tag="$(deployed_tag "$1")"
  git -C "$ROOT" cat-file -e "${tag:-none}^{commit}" 2>/dev/null || return 0
  ! git -C "$ROOT" diff --quiet "$tag" HEAD -- "services/$1" "docker/templates/$(detect_language "$1").Dockerfile"
}

picked=()
case "$selection" in
  all) while read -r s; do picked+=("$s"); done < <(services) ;;
  changed) while read -r s; do if has_changed "$s"; then picked+=("$s"); fi; done < <(services) ;;
  *)
    IFS=', ' read -r -a requested <<< "$selection"
    for s in "${requested[@]}"; do
      services | grep -qxF -- "$s" || die "unknown service: $s"
      picked+=("$s")
    done ;;
esac

if [ ${#picked[@]} -eq 0 ]; then echo '[]'; else printf '"%s"\n' "${picked[@]}" | sort -u | paste -sd, - | sed 's/^/[/; s/$/]/'; fi
