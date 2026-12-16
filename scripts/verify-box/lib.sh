# Shared by setup.sh, proof.sh and browser-test.sh (POSIX sh, sourced, never run).
#
# The factory's verify box (lf-factory ADR 0030) mounts a per-repo cache at /cache: read-write
# while Prepare runs `setup` (egress only to the factory's [sandbox] domains), read-only in
# Verify, which has no internet at all. The image's own Node is 20 and calvin needs 26, so
# setup puts the pinned Node, npm's cache and Temporal's test server in the cache, and the
# proof and browser_test commands run from there. Without the cache (a developer machine, a
# story worktree, CI) they use the `node` on PATH, which must be Node 26.

NODE_VERSION=26.15.0
# node-v26.15.0-linux-x64.tar.gz in https://nodejs.org/dist/v26.15.0/SHASUMS256.txt
NODE_SHA256=a531f5c08156828506cb0db029ef0ed4c4411482a2961763bcb1408ff2dbc0c0
NODE_DIST=node-v$NODE_VERSION-linux-x64

BOX_CACHE=${CALVIN_BOX_CACHE:-/cache}
BOX_NODE=$BOX_CACHE/toolchain/$NODE_DIST
BOX_TEMPORAL=$BOX_CACHE/temporal

# True when the box's cache is mounted and writable: Prepare, not Verify or a host.
in_prepare() {
  [ -d "$BOX_CACHE" ] && [ -w "$BOX_CACHE" ]
}

# The cache's Node first on PATH when it is there; otherwise PATH is left alone.
use_toolchain() {
  if [ -x "$BOX_NODE/bin/node" ]; then
    PATH=$BOX_NODE/bin:$PATH
    export PATH
  fi
}

need_node26() {
  if ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 26 ? 0 : 1)' 2>/dev/null; then
    echo "calvin needs Node 26 (found $(node --version 2>/dev/null || echo none)): run setup in the box, or install Node 26" >&2
    exit 1
  fi
}

# Temporal's test server, fetched by setup into the cache. The SDK runs it from $TMPDIR, and the
# cache is read-only in Verify, so it is copied to a new writable folder, `temporal_tmp`, which
# becomes the app's or the tests' TMPDIR (`with_temporal_tmp`). With no copy in the cache (outside
# the box) `temporal_tmp` is empty and the SDK downloads the server on first use, as before.
temporal_tmp=
use_temporal_server() {
  for server in "$BOX_TEMPORAL"/temporal-test-server-*; do
    [ -f "$server" ] || continue
    if [ -z "$temporal_tmp" ]; then
      temporal_tmp=$(mktemp -d "${TMPDIR:-/tmp}/calvin-temporal.XXXXXX")
    fi
    cp "$server" "$temporal_tmp/"
    chmod u+x "$temporal_tmp/${server##*/}"
  done
}

with_temporal_tmp() {
  if [ -n "$temporal_tmp" ]; then
    TMPDIR=$temporal_tmp "$@"
  else
    "$@"
  fi
}

# Downloads the pinned Node, checks its SHA-256 and unpacks it into the cache, once. Parallel
# Prepares of one repo share the cache, so it unpacks into a private folder and renames it into
# place; a round that loses the race keeps the winner's copy.
install_node() {
  if [ -x "$BOX_NODE/bin/node" ]; then
    return 0
  fi
  if [ "$(uname -m)" != x86_64 ]; then
    echo "setup: the pinned Node is linux-x64 only (this is $(uname -m))" >&2
    exit 1
  fi
  mkdir -p "$BOX_CACHE/toolchain"
  work=$(mktemp -d "$BOX_CACHE/toolchain/.install.XXXXXX")
  echo "setup: installing Node $NODE_VERSION into the cache"
  if ! curl -fsSL --retry 3 -o "$work/node.tar.gz" "https://nodejs.org/dist/v$NODE_VERSION/$NODE_DIST.tar.gz"; then
    rm -rf "$work"
    echo "setup: downloading Node $NODE_VERSION failed" >&2
    exit 1
  fi
  if ! echo "$NODE_SHA256  $work/node.tar.gz" | sha256sum -c --status -; then
    rm -rf "$work"
    echo "setup: Node $NODE_VERSION's SHA-256 does not match nodejs.org's SHASUMS256.txt" >&2
    exit 1
  fi
  tar -xzf "$work/node.tar.gz" -C "$work"
  if [ "$("$work/$NODE_DIST/bin/node" --version)" != "v$NODE_VERSION" ]; then
    rm -rf "$work"
    echo "setup: the unpacked Node is not $NODE_VERSION" >&2
    exit 1
  fi
  mv -T "$work/$NODE_DIST" "$BOX_NODE" 2>/dev/null || [ -x "$BOX_NODE/bin/node" ]
  rm -rf "$work"
}

# Fetches Temporal's time-skipping test server for this SDK version into the cache, once.
fetch_temporal_server() {
  sdk=$(node -p 'JSON.parse(require("fs").readFileSync("node_modules/@temporalio/testing/package.json", "utf8")).version')
  if ls "$BOX_TEMPORAL"/temporal-test-server-*"$sdk"* >/dev/null 2>&1; then
    return 0
  fi
  mkdir -p "$BOX_TEMPORAL"
  work=$(mktemp -d "$BOX_TEMPORAL/.fetch.XXXXXX")
  echo "setup: fetching Temporal's test server for SDK $sdk into the cache"
  if ! TMPDIR=$work node scripts/verify-box/fetch-temporal-server.ts; then
    rm -rf "$work"
    echo "setup: fetching Temporal's test server failed" >&2
    exit 1
  fi
  for server in "$work"/temporal-test-server-*; do
    [ -f "$server" ] && mv -f "$server" "$BOX_TEMPORAL/"
  done
  rm -rf "$work"
}
