#!/bin/sh
# calvin's [commands] setup. In the verify box's Prepare (the cache mounted read-write): the
# pinned Node 26, `npm ci` with npm's cache in the cache, and Temporal's test server, so Verify
# downloads nothing. Anywhere else (a story worktree, a developer machine): `npm ci` with the
# Node on PATH, as before.
set -eu
cd "$(dirname "$0")/../.."
. scripts/verify-box/lib.sh

if in_prepare; then
  install_node
  use_toolchain
  need_node26
  npm_config_cache=$BOX_CACHE/npm
  npm_config_update_notifier=false
  export npm_config_cache npm_config_update_notifier
  npm ci --no-audit --no-fund
  fetch_temporal_server
elif [ -f package-lock.json ]; then
  npm ci --no-audit --no-fund
fi
