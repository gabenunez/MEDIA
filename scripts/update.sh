#!/usr/bin/env bash
# Zero-downtime MEDIA! updater. Stages and builds an isolated release, starts
# it on the inactive slot, verifies health, promotes traffic atomically, then
# drains and retires the previous slot. The live install is never rebuilt in
# place while it is serving requests.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export MEDIA_INSTALL_DIR="${MEDIA_INSTALL_DIR:-$ROOT}"
export MEDIA_REPO="${MEDIA_REPO:-https://github.com/gabenunez/MEDIA.git}"
export MEDIA_BRANCH="${MEDIA_BRANCH:-main}"
export PATH="${HOME}/node/bin:${PATH:-}"

exec node "$ROOT/scripts/release-manager.mjs" update "$@"
