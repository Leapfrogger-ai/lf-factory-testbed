// Exits 0 when the preview proof.sh started answers /healthz, 1 otherwise. It connects to
// PREVIEW_HOST:PREVIEW_PORT directly and names the base URL's host in the Host header, so it
// needs no name resolution and the preview doesn't redirect it to its base URL.
import { request } from 'node:http';

const host = process.env.PREVIEW_HOST ?? '127.0.0.1';
const port = Number(process.env.PREVIEW_PORT ?? 8090);
const base = new URL(process.env.PREVIEW_BASE_URL ?? `http://localhost:${port}`);

const req = request({ host, port, path: '/healthz', headers: { Host: base.host }, timeout: 2_000 }, (res) => {
  res.resume();
  process.exit(res.statusCode === 200 ? 0 : 1);
});
req.on('timeout', () => req.destroy());
req.on('error', () => process.exit(1));
req.end();
