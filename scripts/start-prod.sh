#!/usr/bin/env bash
# Stable MEDIA! service supervisor. It keeps the runtime supervisor alive even
# on non-systemd seedboxes, while systemd still provides boot integration and
# a second restart layer.
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export MEDIA_INSTALL_DIR="${MEDIA_INSTALL_DIR:-$ROOT}"
export PATH="${HOME}/node/bin:${PATH:-}"

stopping=0
child_pid=""

forward_stop() {
  stopping=1
  if [[ -n "$child_pid" ]] && kill -0 "$child_pid" 2>/dev/null; then
    kill -TERM "$child_pid" 2>/dev/null || true
  fi
}

trap forward_stop TERM INT

while [[ "$stopping" -eq 0 ]]; do
  node "$ROOT/scripts/runtime-supervisor.mjs" "$@" &
  child_pid=$!
  wait "$child_pid"
  code=$?
  child_pid=""
  [[ "$stopping" -eq 1 ]] && break
  if [[ "$code" -eq 0 ]]; then
    echo "MEDIA! runtime exited cleanly; another supervisor may be active" >&2
    break
  fi
  echo "MEDIA! runtime exited (code $code); restarting in 1s" >&2
  sleep 1
done

exit 0
