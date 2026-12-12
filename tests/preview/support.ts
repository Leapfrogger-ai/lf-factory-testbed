import { resetDb, testDb } from '../support/db.ts';
import { startRuntime, type Runtime } from '../../preview/runtime.ts';

export const PREVIEW_BASE_URL = 'http://preview.test';

/** A preview runtime over the (emptied) test database. */
export async function testRuntime(): Promise<Runtime> {
  await resetDb(testDb().db);
  return startRuntime({ databaseUrl: process.env.TEST_DATABASE_URL!, baseUrl: PREVIEW_BASE_URL });
}

export const sameOrigin = { 'Sec-Fetch-Site': 'same-origin' };
