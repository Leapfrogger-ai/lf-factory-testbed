#!/bin/sh
# calvin's [commands] proof: calvin's preview (the app on fakes, preview/main.ts) at
# http://calvin.test:8090, listening on 127.0.0.1:8090. In the verify box calvin.test resolves to
# the box's loopback (docs/verify-app/SKILL.md lists it under app_hosts).
#
#   proof.sh                  starts the app in the foreground; Ctrl-C or SIGTERM stops it.
#   proof.sh <script> [args]  starts a fresh app, waits until it answers, runs `node <script>`
#                             with BASE_URL set, then stops the app and exits with the script's
#                             status. The app's output goes to <script without extension>.server.log.
#
# PREVIEW_HOST, PREVIEW_PORT and PREVIEW_BASE_URL override the defaults.
set -eu
if [ $# -gt 0 ]; then
  case $1 in /*) script=$1 ;; *) script=$PWD/$1 ;; esac
  shift
fi
cd "$(dirname "$0")/../.."
. scripts/verify-box/lib.sh

use_toolchain
need_node26
use_temporal_server

PREVIEW_HOST=${PREVIEW_HOST:-127.0.0.1}
PREVIEW_PORT=${PREVIEW_PORT:-8090}
PREVIEW_BASE_URL=${PREVIEW_BASE_URL:-http://calvin.test:8090}
export PREVIEW_HOST PREVIEW_PORT PREVIEW_BASE_URL

if [ -z "${script:-}" ]; then
  with_temporal_tmp exec node preview/main.ts
fi

if [ ! -f "$script" ]; then
  echo "proof: no such script: $script" >&2
  exit 2
fi
log=${script%.*}.server.log

# The app runs in its own process group, so stopping it also stops the Postgres and Temporal test
# server it started, whatever its own shutdown does.
if command -v setsid >/dev/null 2>&1; then
  with_temporal_tmp exec setsid node preview/main.ts >"$log" 2>&1 &
  app=$!
  target=-$app
else
  with_temporal_tmp exec node preview/main.ts >"$log" 2>&1 &
  app=$!
  target=$app
fi

stop_app() {
  kill -s TERM -- "$target" 2>/dev/null || return 0
  (sleep 30 && kill -s KILL -- "$target") >/dev/null 2>&1 &
  watchdog=$!
  wait "$app" 2>/dev/null || true
  waited=0
  while kill -s 0 -- "$target" 2>/dev/null && [ "$waited" -lt 10 ]; do
    sleep 1
    waited=$((waited + 1))
  done
  kill -s KILL -- "$target" 2>/dev/null || true
  kill "$watchdog" 2>/dev/null || true
}
finish() {
  stop_app
  if [ -n "$temporal_tmp" ]; then rm -rf "$temporal_tmp"; fi
}
trap finish EXIT
trap 'exit 143' TERM
trap 'exit 130' INT

waited=0
until node scripts/verify-box/ready.ts; do
  if ! kill -0 "$app" 2>/dev/null; then
    echo "proof: the app stopped before it answered; its log ($log):" >&2
    cat "$log" >&2
    exit 1
  fi
  waited=$((waited + 1))
  if [ "$waited" -ge 180 ]; then
    echo "proof: the app did not answer at $PREVIEW_BASE_URL within 180 s; see $log" >&2
    exit 1
  fi
  sleep 1
done

set +e
BASE_URL=$PREVIEW_BASE_URL node "$script" "$@"
status=$?
set -e
exit "$status"
