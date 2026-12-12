import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { importsIntoForbiddenDirs } from './support/layout.ts';

const srcFiles = readdirSync('src', { recursive: true, encoding: 'utf8' })
  // Co-located *.test.ts files are tests: they may use tests/support. The rule is for the code that runs in production.
  .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
  .map((file) => ({ file: `src/${file}`, text: readFileSync(join('src', file), 'utf8') }));

test('app code in src/ never imports tests/ or preview/', () => {
  expect(importsIntoForbiddenDirs(srcFiles)).toEqual([]);
});

test('the check catches a planted import', () => {
  expect(
    importsIntoForbiddenDirs([
      { file: 'src/web/x.ts', text: "import { a } from '../../tests/support/fakes.ts';" },
      { file: 'src/y.ts', text: "const m = await import('../preview/seed.ts');" },
      { file: 'src/z.ts', text: "export { b } from './web/app.ts';\nimport type { C } from '../src/db/client.ts';" },
    ]),
  ).toEqual(['src/web/x.ts: ../../tests/support/fakes.ts', 'src/y.ts: ../preview/seed.ts']);
});

test("app code stamps times with its own clock, never Postgres's", () => {
  // deps.now is the one clock (CODING_STANDARDS: boundaries through deps), so time-controlled runs stay consistent.
  const wallClock = /sql`[^`]*\bnow\(\)|current_timestamp|\$onUpdate\(/i;
  expect(srcFiles.filter((f) => wallClock.test(f.text)).map((f) => f.file)).toEqual([]);
  // The column defaults stay only for the previous release (see src/db/schema.ts); nothing else may add one.
  expect(srcFiles.filter((f) => f.text.includes('defaultNow(')).map((f) => f.file)).toEqual(['src/db/schema.ts']);
});

test('the clock check catches Postgres time in a query', () => {
  const wallClock = /sql`[^`]*\bnow\(\)|current_timestamp|\$onUpdate\(/i;
  expect(['set({ at: sql`now()` })', 'sql`select NOW() as t`', 'sql`current_timestamp`', 'deps.now()'].map((t) => wallClock.test(t))).toEqual([
    true, true, true, false,
  ]);
});

test('the image copies only the package files, drizzle, public and src', () => {
  const sources = readFileSync('Dockerfile', 'utf8')
    .split('\n')
    .filter((line) => /^COPY\s/.test(line))
    .flatMap((line) => line.trim().split(/\s+/).slice(1, -1));
  expect(sources.length).toBeGreaterThan(0);
  for (const source of sources) {
    expect(['package.json', 'package-lock.json', 'drizzle', 'public', 'src']).toContain(source);
  }
});

test('.dockerignore keeps tests and preview out', () => {
  const lines = readFileSync('.dockerignore', 'utf8').split('\n').map((line) => line.trim());
  expect(lines).toContain('tests');
  expect(lines).toContain('preview');
});

test('tests/ and preview/ say what they are', () => {
  for (const [path, shipped] of [
    ['tests/CLAUDE.md', 'never shipped'],
    ['preview/CLAUDE.md', 'never deployed'],
  ] as const) {
    expect(existsSync(path)).toBe(true);
    const text = readFileSync(path, 'utf8');
    expect(text).toContain('never imported by `src/`');
    expect(text).toContain(shipped);
  }
});
