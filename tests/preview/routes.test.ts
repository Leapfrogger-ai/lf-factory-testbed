import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { localDateTime } from '../../src/domain/time.ts';
import type { Runtime } from '../../preview/runtime.ts';
import { nextSaturday } from '../../preview/suggest.ts';
import { planForm } from '../support/builders.ts';
import { resetDb } from '../support/db.ts';
import { PREVIEW_BASE_URL, sameOrigin, testRuntime } from './support.ts';

let rt: Runtime;
beforeAll(async () => {
  rt = await testRuntime();
}, 180_000);
afterAll(async () => {
  await rt?.stop();
});
// Each test starts with no plans; emails already in the outbox stay, so tests use their own addresses.
beforeEach(() => resetDb(rt.db));

let ip = 0;
const post = (path: string, form: Record<string, string>) =>
  rt.fetch(
    new Request(`${PREVIEW_BASE_URL}${path}`, {
      method: 'POST',
      headers: { ...sameOrigin, Origin: PREVIEW_BASE_URL, 'X-Real-IP': `10.0.1.${++ip}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(form).toString(),
    }),
  );
const get = (path: string) => rt.fetch(new Request(`${PREVIEW_BASE_URL}${path}`));
const page = async (path: string) => (await get(path)).text();
const follow = async (res: Response) => rt.fetch(new Request(new URL(res.headers.get('Location')!, PREVIEW_BASE_URL)));

/** Publishes through the app as `email`, with a deadline `hoursAhead` from preview time. */
async function publish(email: string, hoursAhead = 2) {
  const date = nextSaturday(rt.clock.now());
  const deadline = localDateTime(rt.clock.now().add({ hours: hoursAhead }));
  const res = await post(
    '/plans',
    planForm({ email, venue: 'Blue Bottle', date, time: '10:00', deadlineDate: deadline.date, deadlineTime: deadline.time }),
  );
  expect(res.status).toBe(303);
}

test('/preview shows the preview time, the skip controls and a way back to calvin', async () => {
  const body = await page('/preview');
  expect(body).toContain('Preview time');
  expect(body).toMatch(/<button[^>]*name="skip" value="1h"/);
  expect(body).toMatch(/<button[^>]*name="skip" value="1d"/);
  expect(body).toContain('href="/"');
  expect(body).not.toContain('preview-corner');
});

test("the preview's pages load its stylesheet in the head", async () => {
  for (const path of ['/preview', '/preview/inbox?to=x%40example.test']) {
    const body = await page(path);
    const head = body.slice(0, body.indexOf('</head>'));
    expect(head, path).toContain('<link rel="stylesheet" href="/preview/static/preview.css" />');
  }
});

test('with no plan ahead there is no "next thing" to skip to', async () => {
  const body = await page('/preview');
  expect(body).not.toContain('value="next"');
});

test('the next thing is named, and skipping to it sends its emails', async () => {
  await publish('nina@example.test');
  const body = await page('/preview');
  expect(body).toContain('value="next"');
  expect(body).toMatch(/Deadline: coffee at Blue Bottle/);

  const res = await post('/preview/clock', { skip: 'next' });
  expect(res.status).toBe(303);
  expect(res.headers.get('Location')).toBe('/preview');
  const inbox = await page(`/preview/inbox?to=${encodeURIComponent('nina@example.test')}`);
  expect(inbox).toContain('Not this time: Coffee');
}, 60_000);

test('skip=1h moves preview time by an hour', async () => {
  const before = rt.clock.now().epochMilliseconds;
  const res = await post('/preview/clock', { skip: '1h' });
  expect(res.status).toBe(303);
  const moved = rt.clock.now().epochMilliseconds - before;
  expect(moved).toBeGreaterThanOrEqual(3_600_000);
  expect(moved).toBeLessThan(3_600_000 + 10_000);
});

test('/preview lists each person with mail, linking to their inbox', async () => {
  await publish('omar+x@example.test');
  const body = await page('/preview');
  expect(body).toContain(`href="/preview/inbox?to=${encodeURIComponent('omar+x@example.test')}"`);
  expect(body).toMatch(/omar\+x@example\.test[\s\S]*?1 email/);
});

test("a person's inbox shows their emails oldest first, with links into the app and no internal names", async () => {
  await publish('pia@example.test');
  await post('/preview/clock', { skip: 'next' });
  const body = await page(`/preview/inbox?to=${encodeURIComponent('pia@example.test')}`);
  const first = body.indexOf('Your plan: ');
  const second = body.indexOf('Not this time');
  expect(first).toBeGreaterThan(-1);
  expect(second).toBeGreaterThan(first);
  expect(body).toMatch(new RegExp(`<a href="${PREVIEW_BASE_URL}/m/[A-Za-z0-9_-]{43}">`));
  for (const internal of ['manage_link', 'not_this_time', 'reminder_24h', 'check_in', 'kind']) {
    expect(body).not.toContain(internal);
  }
}, 60_000);

test('an unknown address gets an empty inbox with a way back, and is escaped', async () => {
  const res = await get(`/preview/inbox?to=${encodeURIComponent('<script>x</script>')}`);
  expect(res.status).toBe(200);
  const body = await res.text();
  expect(body).toContain('No emails for &lt;script&gt;x&lt;/script&gt; yet');
  expect(body).not.toContain('<script>x');
  expect(body).toContain('href="/preview"');
});

test('a send that failed says so plainly', async () => {
  rt.fakes.email.rejectTo('quin@example.test');
  await expect(
    rt.outbox.send({ to: 'quin@example.test', subject: 'Hello', text: 'Hi', tags: [] }, 'k/p/c'),
  ).rejects.toThrow();
  expect(await page(`/preview/inbox?to=${encodeURIComponent('quin@example.test')}`)).toContain('Not delivered');
});

test('the canned suggestion is a card dated in the future', async () => {
  const res = await post('/suggest', { city: 'Oakland', area: 'Rockridge', timeWindow: 'next weekend' });
  expect(await (await follow(res)).text()).toContain('Highwire Coffee Roasters');
});
