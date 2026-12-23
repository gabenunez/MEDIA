#!/usr/bin/env bash
# Promote the previously active staged release and drain the current one.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export MEDIA_INSTALL_DIR="${MEDIA_INSTALL_DIR:-$ROOT}"
export PATH="${HOME}/node/bin:${PATH:-}"

exec node "$ROOT/scripts/release-manager.mjs" rollback "$@"
