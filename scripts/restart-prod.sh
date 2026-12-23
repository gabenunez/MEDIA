#!/usr/bin/env bash
# Reconfigure or restart MEDIA! through a staged blue/green slot swap.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export MEDIA_INSTALL_DIR="${MEDIA_INSTALL_DIR:-$ROOT}"
export PATH="${HOME}/node/bin:${PATH:-}"

exec node "$ROOT/scripts/release-manager.mjs" restart "$@"
