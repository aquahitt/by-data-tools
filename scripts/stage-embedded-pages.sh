#!/usr/bin/env bash
set -euo pipefail

site_root=$1
mkdir -p "$site_root/v"

# Older releases may predate the embedded API. Once a release has the JS asset,
# every companion asset must be present and the hash must match.
tags=$(gh api --paginate "repos/$GITHUB_REPOSITORY/releases?per_page=100" --jq '
  .[] | select(.draft == false and .prerelease == false)
  | select(any(.assets[]; .name == "by-data-tools.js"))
  | if .immutable then .tag_name else error("Mutable embedded release: " + .tag_name) end
' | sort -V)
latest=''
while IFS= read -r tag; do
  [[ $tag =~ ^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]] || continue
  version=${tag#v}
  dest="$site_root/v/$version"
  gh release download "$tag"     --pattern by-data-tools.js --pattern by-data-tools.js.sha256     --pattern manifest.json --pattern by-data-tools.d.ts --dir "$dest"
  (cd "$dest" && sha256sum --strict --check by-data-tools.js.sha256)
  jq -e --arg version "$version" '.version == $version' "$dest/manifest.json" > /dev/null
  latest=$version
done <<< "$tags"

if [[ -n $latest ]]; then
  address="v/$latest/by-data-tools.js"
  read -r sha256 _ < "$site_root/$address.sha256"
  jq -n --arg version "$latest" --arg address "$address" --arg sha256 "$sha256" \
    '{version: $version, address: $address, sha256: $sha256}' > "$site_root/latest.json"
fi
