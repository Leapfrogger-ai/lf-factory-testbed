import { afterAll, beforeAll, expect, test } from 'vitest';
import { assertNotDefaultTemporal, type Runtime } from '../../preview/runtime.ts';
import { PREVIEW_BASE_URL, sameOrigin, testRuntime } from './support.ts';

let rt: Runtime;
beforeAll(async () => {
  rt = await testRuntime();
}, 180_000);
afterAll(async () => {
  await rt?.stop();
});

const get = (path: string) => rt.fetch(new Request(`${PREVIEW_BASE_URL}${path}`));
const post = (path: string) =>
  rt.fetch(
    new Request(`${PREVIEW_BASE_URL}${path}`, {
      method: 'POST',
      headers: { ...sameOrigin, Origin: PREVIEW_BASE_URL, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: '',
    }),
  );

test("the start address is calvin's own home page", async () => {
  expect(rt.startUrl).toBe(`${PREVIEW_BASE_URL}/`);
  const res = await get('/');
  expect(res.status).toBe(200);
  expect(await res.text()).toContain('Suggest a plan');
});

test('healthz is ok', async () => {
  expect(await (await get('/healthz')).text()).toBe('ok');
});

test('the show is gone: no tour pages, scenarios, metrics, outbox, switches or reset', async () => {
  for (const path of ['/preview/scenarios', '/preview/metrics', '/preview/outbox']) {
    expect((await get(path)).status, path).toBe(404);
  }
  for (const path of ['/preview/reset', '/preview/switches', '/preview/scenarios/whole-life']) {
    expect((await post(path)).status, path).toBe(404);
  }
});

test('an app page carries one quiet corner link to the inbox, and nothing else from the preview', async () => {
  const body = await (await get('/')).text();
  expect(body.match(/class="preview-corner"/g)).toHaveLength(1);
  expect(body).toMatch(/<a class="preview-corner" href="\/preview"[^>]*>Inbox · 0<\/a>/);
  expect(body).toContain('/preview/static/preview.css');
  expect(body).not.toContain('preview-bar');
  expect(body).not.toContain('<form method="post" action="/preview');
});

test('the corner link is not added to non-HTML responses', async () => {
  const css = await get('/static/app.css');
  expect(await css.text()).not.toContain('preview-corner');
});

test('refuses a Temporal address on port 7233', () => {
  expect(() => assertNotDefaultTemporal('127.0.0.1:7233')).toThrow('refusing Temporal on port 7233');
  expect(() => assertNotDefaultTemporal('localhost:7233')).toThrow('refusing Temporal on port 7233');
  expect(() => assertNotDefaultTemporal('127.0.0.1:41234')).not.toThrow();
});

test('its own Temporal test server is not on port 7233', () => {
  expect(rt.temporalAddress.endsWith(':7233')).toBe(false);
});

test('a POST from another origin gets a page naming the right address', async () => {
  const res = await rt.fetch(
    new Request(`${PREVIEW_BASE_URL}/preview/clock`, {
      method: 'POST',
      headers: { Origin: 'http://192.168.86.20:8090', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'skip=1h',
    }),
  );
  expect(res.status).toBe(403);
  expect(await res.text()).toContain(`${PREVIEW_BASE_URL}/`);
});
