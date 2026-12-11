import pg from 'pg';
import { migrate } from '../../src/db/migrate.ts';
import { resetDb, testDb } from '../support/db.ts';
import { startRuntime, type Runtime, type Seeder } from '../../preview/runtime.ts';

export const PREVIEW_BASE_URL = 'http://preview.test';

let created: string | undefined;

/** A second database next to the test database, for scenario runs; created and migrated once. */
export async function scenarioDbUrl(): Promise<string> {
  if (created) return created;
  const url = new URL(process.env.TEST_DATABASE_URL!);
  const name = `${decodeURIComponent(url.pathname.slice(1))}_scenarios`;
  const admin = new URL(url.href);
  admin.pathname = '/postgres';
  const client = new pg.Client({ connectionString: admin.href });
  await client.connect();
  try {
    const existing = await client.query('select 1 from pg_database where datname = $1', [name]);
    if (existing.rowCount === 0) await client.query(`create database "${name.replaceAll('"', '""')}"`);
  } finally {
    await client.end();
  }
  url.pathname = `/${name}`;
  await migrate(url.href);
  created = url.href;
  return created;
}

/** A preview runtime over the (emptied) test database. */
export async function testRuntime(seeder?: Seeder): Promise<Runtime> {
  await resetDb(testDb().db);
  return startRuntime({
    databaseUrl: process.env.TEST_DATABASE_URL!,
    scenarioDatabaseUrl: await scenarioDbUrl(),
    baseUrl: PREVIEW_BASE_URL,
  }, seeder);
}

export const sameOrigin = { 'Sec-Fetch-Site': 'same-origin' };
