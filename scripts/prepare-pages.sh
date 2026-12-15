#!/usr/bin/env bash
set -euo pipefail
root="${1:?Pass the published wwwroot directory}"
for asset in index.html manifest.webmanifest service-worker.js service-worker-assets.js js/html-editor.js; do
  test -s "$root/$asset" || { echo "Missing published asset: $asset" >&2; exit 1; }
done

# Keep old links working while making the editor the main landing page.
mkdir -p "$root/html-editor"
cp "$root/index.html" "$root/html-editor/index.html"
cp "$root/index.html" "$root/404.html"
cp "$(dirname "$0")/../CNAME" "$root/CNAME"
touch "$root/.nojekyll"
if [[ -n "${GITHUB_SHA:-}" ]]; then
  printf '%s\n' "$GITHUB_SHA" > "$root/build-version.txt"
fi
