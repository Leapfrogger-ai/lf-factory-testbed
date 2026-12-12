// Runs calvin on fakes for the operator to try: `npm run preview`. Never deployed (see preview/CLAUDE.md).
import { rm } from 'node:fs/promises';
import { serve } from '@hono/node-server';
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import { migrate } from '../src/db/migrate.ts';
import { startRuntime } from './runtime.ts';

const host = process.env.PREVIEW_HOST ?? '127.0.0.1';
const port = Number(process.env.PREVIEW_PORT ?? 8090);
const baseUrl = (process.env.PREVIEW_BASE_URL ?? `http://localhost:${port}`).replace(/\/$/, '');
const pgPort = Number(process.env.PREVIEW_PG_PORT ?? 5436);
const dataDir = '.factory/preview-pgdata';
// A local throwaway database on 127.0.0.1 only; this is not a secret.
const auth = { user: 'postgres', password: 'preview' };

await rm(dataDir, { recursive: true, force: true });
const postgres = new EmbeddedPostgres({
  databaseDir: dataDir,
  port: pgPort,
  ...auth,
  persistent: false,
  postgresFlags: ['-c', 'unix_socket_directories=', '-c', 'listen_addresses=127.0.0.1'],
  onLog: () => {},
});
await postgres.initialise();
await postgres.start();

const urlFor = (name: string) => `postgres://${auth.user}:${auth.password}@127.0.0.1:${pgPort}/${name}`;
const admin = new pg.Client({ connectionString: urlFor('postgres') });
await admin.connect();
await admin.query('create database calvin_preview');
await admin.end();
await migrate(urlFor('calvin_preview'));

const rt = await startRuntime({ databaseUrl: urlFor('calvin_preview'), baseUrl });
const server = serve({ fetch: rt.fetch, hostname: host, port });
console.log(`calvin preview: ${rt.startUrl}  (inbox and skip ahead at ${baseUrl}/preview; listening on ${host}:${port})`);

let stopping = false;
async function shutdown(): Promise<void> {
  if (stopping) return;
  stopping = true;
  server.close();
  await rt.stop();
  await postgres.stop();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
