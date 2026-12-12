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

test('a page opened at any other address moves to the base URL, keeping its path and query', async () => {
  for (const other of ['http://localhost:8090', 'http://rodbot1:8090', 'http://127.0.0.1:8090']) {
    const res = await rt.fetch(new Request(`${other}/p/abc?x=1`));
    expect(res.status, other).toBe(302);
    expect(res.headers.get('Location'), other).toBe(`${PREVIEW_BASE_URL}/p/abc?x=1`);
  }
});

test('the home page and the inbox also move to the base URL before any form is shown', async () => {
  for (const path of ['/', '/preview', '/preview/inbox?to=mia%40example.com']) {
    const res = await rt.fetch(new Request(`http://localhost:8090${path}`));
    expect(res.status, path).toBe(302);
    expect(res.headers.get('Location'), path).toBe(`${PREVIEW_BASE_URL}${path}`);
    expect(await res.text(), path).not.toContain('<form');
  }
});

test('a form posted from the base URL with only an Origin header, as a browser does over http, is accepted', async () => {
  const res = await rt.fetch(
    new Request(`${PREVIEW_BASE_URL}/preview/clock`, {
      method: 'POST',
      headers: { Origin: PREVIEW_BASE_URL, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'skip=1h',
    }),
  );
  expect(res.status).toBe(303);
  expect(res.headers.get('Location')).toBe('/preview');
});

test('a form posted at another address is sent to the home page at the base URL, not rejected', async () => {
  const res = await rt.fetch(
    new Request('http://localhost:8090/suggest', {
      method: 'POST',
      headers: { Origin: 'http://localhost:8090', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'text=coffee',
    }),
  );
  expect(res.status).toBe(303);
  expect(res.headers.get('Location')).toBe(`${PREVIEW_BASE_URL}/`);
});
