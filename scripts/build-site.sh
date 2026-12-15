#!/usr/bin/env bash
# Build into a fresh directory first so removed or re-drafted pages cannot survive.
set -euo pipefail
repo="$(cd "$(dirname "$0")/.." && pwd -P)"
cd "$repo"
mkdir -p publish
stage="$(mktemp -d "$repo/publish/.site-stage.XXXXXXXX")"
cleanup() {
  case "$stage" in "$repo"/publish/.site-stage.*) rm -rf -- "$stage";; esac
}
trap cleanup EXIT
npm run content:build
"${DOTNET_BIN:-dotnet}" publish MyBlazorApp/MyBlazorApp.csproj -c Release -o "$stage/bundle"
bash scripts/prepare-pages.sh "$stage/bundle/wwwroot"
node scripts/verify-pages.mjs "$stage/bundle/wwwroot"
if [ -e publish/wwwroot ]; then mv publish/wwwroot "$stage/previous"; fi
if ! mv "$stage/bundle/wwwroot" publish/wwwroot; then
  if [ -e "$stage/previous" ]; then mv "$stage/previous" publish/wwwroot; fi
  exit 1
fi
