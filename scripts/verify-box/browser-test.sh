#!/bin/sh
# calvin's [commands] browser_test: only the tests that need a browser (tests/e2e), which plain
# `npx vitest run` leaves out. Extra arguments are vitest filters, e.g. ./tests/e2e/x.test.ts
# (the factory's box_test passes the files it was given). The tests take Chrome or Chromium from
# CHROME_PATH (the box sets /usr/bin/chromium).
set -eu
cd "$(dirname "$0")/../.."
. scripts/verify-box/lib.sh

use_toolchain
need_node26
use_temporal_server
if [ -z "$temporal_tmp" ]; then
  exec node node_modules/vitest/vitest.mjs run --config vitest.e2e.config.ts "$@"
fi
set +e
TMPDIR=$temporal_tmp node node_modules/vitest/vitest.mjs run --config vitest.e2e.config.ts "$@"
status=$?
rm -rf "$temporal_tmp"
exit "$status"
