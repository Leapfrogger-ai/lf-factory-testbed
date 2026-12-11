import { afterAll, beforeAll, expect, test } from 'vitest';
import { assertNotDefaultTemporal, type Runtime } from '../../preview/runtime.ts';
import { PREVIEW_BASE_URL, testRuntime } from './support.ts';

let rt: Runtime;
beforeAll(async () => {
  rt = await testRuntime();
}, 180_000);
afterAll(async () => {
  await rt?.stop();
});

const get = (path: string) => rt.fetch(new Request(`${PREVIEW_BASE_URL}${path}`));

test('serves the real app', async () => {
  const res = await get('/');
  expect(res.status).toBe(200);
  expect(await res.text()).toContain('Suggest a plan');
});

test('healthz is ok', async () => {
  expect(await (await get('/healthz')).text()).toBe('ok');
});

test('app pages carry the preview bar linking to the tour, outbox and scenarios', async () => {
  const body = await (await get('/')).text();
  const bar = body.slice(body.indexOf('<nav class="preview-bar"'), body.indexOf('</nav>', body.indexOf('preview-bar')));
  expect(bar).toContain('href="/preview"');
  expect(bar).toContain('href="/preview/outbox"');
  expect(bar).toContain('href="/preview/scenarios"');
  expect(bar).not.toContain('style=');
  expect(bar).not.toContain('<script');
  expect(body).toContain('/preview/static/preview.css');
});

test('refuses a Temporal address on port 7233', () => {
  expect(() => assertNotDefaultTemporal('127.0.0.1:7233')).toThrow('refusing Temporal on port 7233');
  expect(() => assertNotDefaultTemporal('localhost:7233')).toThrow('refusing Temporal on port 7233');
  expect(() => assertNotDefaultTemporal('127.0.0.1:41234')).not.toThrow();
});

test('its own Temporal test server is not on port 7233', () => {
  expect(rt.temporalAddress.endsWith(':7233')).toBe(false);
});

test('a POST from another origin is 403', async () => {
  const res = await rt.fetch(
    new Request(`${PREVIEW_BASE_URL}/p/x/commit`, {
      method: 'POST',
      headers: { Origin: 'http://192.168.86.20:8090', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'name=A&email=a%40x.test',
    }),
  );
  expect(res.status).toBe(403);
});

test("the start URL is the base URL's /preview", () => {
  expect(rt.startUrl).toBe(`${PREVIEW_BASE_URL}/preview`);
});
