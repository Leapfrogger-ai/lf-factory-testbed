import { configDefaults, defineConfig } from 'vitest/config';

const port = Number(process.env.FACTORY_PORT_BASE ?? 20000) + 2;
const database = process.env.FACTORY_DB_NAME ?? 'calvin_test';

/** The tests that need a browser. `npx vitest run` (the `test` command) leaves them out; `browser_test` runs only them. */
export const BROWSER_TESTS = 'tests/e2e/**';

export function calvinConfig({ browser }: { browser: boolean }) {
  return defineConfig({
    test: {
      globalSetup: ['tests/support/global-setup.ts'],
      fileParallelism: false,
      testTimeout: 30_000,
      include: browser ? [`${BROWSER_TESTS}/*.test.ts`] : configDefaults.include,
      exclude: browser ? configDefaults.exclude : [...configDefaults.exclude, BROWSER_TESTS],
      env: {
        TEST_DATABASE_URL: `postgres://postgres:calvin@127.0.0.1:${port}/${database}`,
      },
    },
  });
}

export default calvinConfig({ browser: false });
