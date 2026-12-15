#!/usr/bin/env bash
set -euo pipefail
root="${1:?Pass the published wwwroot directory}"
node "$(dirname "$0")/prerender.mjs" "$root"
