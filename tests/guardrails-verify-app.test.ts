import { existsSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import config, { BROWSER_TESTS } from '../vitest.config.ts';

// The factory's verify session follows docs/verify-app/SKILL.md, and its verify box points the skill's app_hosts at
// the app; a template placeholder left in it would be followed literally.
const SKILL = 'docs/verify-app/SKILL.md';

/** The front matter's `app_hosts: [a, b]` list, or null when there is none. */
function appHosts(text: string): string[] | null {
  const front = text.match(/^---\n([\s\S]*?)\n---\n/);
  const line = front?.[1].split('\n').find((l) => l.startsWith('app_hosts:'));
  const list = line?.match(/^app_hosts:\s*\[(.*)\]\s*$/);
  return list ? list[1].split(',').map((h) => h.trim()).filter(Boolean) : null;
}

/** Template placeholders (`[Product Name]`): any `[` outside the app_hosts line, code and Markdown links. */
function placeholders(text: string): string[] {
  const prose = text
    .replace(/^app_hosts:.*$/m, '')
    .replace(/^[ \t]*(```|~~~)[\s\S]*?^[ \t]*\1/gm, '')
    .replace(/`[^`\n]*`/g, '')
    .replace(/\[[^\]\n]*\]\([^)\n]*\)/g, '');
  return prose.split('\n').filter((line) => line.includes('['));
}

test('the verify-app skill names its app hosts and has no placeholders left', () => {
  expect(existsSync(SKILL)).toBe(true);
  const text = readFileSync(SKILL, 'utf8');
  expect(appHosts(text)).toEqual(['calvin.test']);
  expect(text).toContain('http://calvin.test:8090');
  expect(placeholders(text)).toEqual([]);
});

test('the checks catch a missing app_hosts and a planted placeholder', () => {
  expect(appHosts('---\nname: verify-app\n---\n# Verify\n')).toBeNull();
  expect(appHosts('---\napp_hosts: [a.test, b.test]\n---\n')).toEqual(['a.test', 'b.test']);
  expect(
    placeholders('app_hosts: [a.test]\n- **Clock:** [how to skip ahead, exactly].\n`a[0]` and [a link](x.md)\n  ```ts\n  const a = [1];\n  ```\n'),
  ).toEqual(['- **Clock:** [how to skip ahead, exactly].']);
});

test('the proof command serves the base URL the skill names', () => {
  expect(readFileSync('scripts/verify-box/proof.sh', 'utf8')).toContain('PREVIEW_BASE_URL:-http://calvin.test:8090');
});

test('`test` leaves the browser tests to `browser_test`', () => {
  expect(config.test?.exclude).toContain(BROWSER_TESTS);
  const commands = readFileSync('.factory.toml', 'utf8');
  expect(commands).toContain('test = "npx vitest run"');
  expect(commands).toContain('browser_test = "sh scripts/verify-box/browser-test.sh"');
  expect(readFileSync('scripts/verify-box/browser-test.sh', 'utf8')).toContain('--config vitest.e2e.config.ts');
});
