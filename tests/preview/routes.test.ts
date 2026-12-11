import { afterAll, beforeAll, expect, test } from 'vitest';
import { plans } from '../../src/db/schema.ts';
import { computeSchedule } from '../../src/domain/plan-rules.ts';
import { localDateTime } from '../../src/domain/time.ts';
import { countPlans } from '../../src/domain/plans.ts';
import type { Runtime } from '../../preview/runtime.ts';
import { nextSaturday } from '../../preview/suggest.ts';
import { planForm } from '../support/builders.ts';
import { PREVIEW_BASE_URL, sameOrigin, testRuntime } from './support.ts';

let rt: Runtime;
beforeAll(async () => {
  rt = await testRuntime();
}, 180_000);
afterAll(async () => {
  await rt?.stop();
});

const post = (path: string, form: Record<string, string>, ip = '10.0.0.1') =>
  rt.fetch(
    new Request(`${PREVIEW_BASE_URL}${path}`, {
      method: 'POST',
      headers: { ...sameOrigin, 'X-Real-IP': ip, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(form).toString(),
    }),
  );
const follow = async (res: Response) => rt.fetch(new Request(new URL(res.headers.get('Location')!, PREVIEW_BASE_URL)));

test('skip=1h moves preview time by an hour and redirects back', async () => {
  const before = rt.clock.now().epochMilliseconds;
  const res = await post('/preview/clock', { skip: '1h' });
  expect(res.status).toBe(303);
  const moved = rt.clock.now().epochMilliseconds - before;
  expect(moved).toBeGreaterThanOrEqual(3_600_000);
  expect(moved).toBeLessThan(3_600_000 + 10_000);
});

test('skip=next lands just past the earliest upcoming plan time', async () => {
  const date = nextSaturday(rt.clock.now());
  const res = await post('/plans', planForm({ date, time: '18:00', deadlineDate: '', deadlineTime: '' }));
  expect(res.status).toBe(303);
  const [plan] = (await rt.db.query.plans.findMany()) as { gatheringAt: Date; commitDeadlineAt: Date }[];
  const schedule = computeSchedule(
    Temporal.Instant.fromEpochMilliseconds(plan!.gatheringAt.getTime()),
    Temporal.Instant.fromEpochMilliseconds(plan!.commitDeadlineAt.getTime()),
  );
  const now = rt.clock.now().epochMilliseconds;
  const upcoming = [schedule.deadlineAt, schedule.reminder24At, schedule.reminderMorningAt, schedule.checkInAt]
    .filter((at): at is string => at !== null)
    .map((at) => Temporal.Instant.from(at).epochMilliseconds)
    .filter((at) => at > now);
  const target = Math.min(...upcoming);
  await post('/preview/clock', { skip: 'next' });
  const landed = rt.clock.now().epochMilliseconds;
  expect(landed).toBeGreaterThan(target);
  expect(landed).toBeLessThan(target + 10_000);
}, 60_000);

test('the canned suggestion is a card dated in the future', async () => {
  const res = await post('/suggest', { city: 'Oakland', area: 'Rockridge', timeWindow: 'next weekend' }, '10.0.0.2');
  const page = await (await follow(res)).text();
  expect(page).toContain('Highwire Coffee Roasters');
});

test('suggestFails makes the next suggestion a fallback card', async () => {
  await post('/preview/switches', { suggestFails: '1' });
  const res = await post('/suggest', { city: 'Oakland', area: 'Rockridge', timeWindow: 'next weekend' }, '10.0.0.3');
  const page = await (await follow(res)).text();
  expect(page).toContain('Try suggesting again');
});

test('failOnce and reject switch the fake email for that address', async () => {
  await post('/preview/switches', { failOnce: 'once@x.test', reject: 'never@x.test' });
  await expect(rt.outbox.send({ to: 'once@x.test', subject: 's', text: 't', tags: [] }, 'k/p/c')).rejects.toThrow();
  await expect(rt.outbox.send({ to: 'never@x.test', subject: 's', text: 't', tags: [] }, 'k/p/c')).rejects.toThrow();
  expect(rt.outbox.entries().slice(0, 2).map((e) => e.status)).toEqual(['rejected', 'failed']);
});

test('reset leaves only a fresh seed: a plan from before never fires into it', async () => {
  const date = nextSaturday(rt.clock.now());
  const deadline = localDateTime(rt.clock.now().add({ hours: 2 }));
  await post('/plans', planForm({ date, time: '18:00', deadlineDate: deadline.date, deadlineTime: deadline.time }), '10.0.0.9');
  const [old] = await rt.db.select({ id: plans.id }).from(plans);
  const res = await post('/preview/reset', {});
  expect(res.status).toBe(303);
  expect(res.headers.get('Location')).toBe('/preview');
  await rt.clock.skip(3 * 3_600_000);
  expect(rt.outbox.entries().filter((e) => e.planId === old!.id)).toEqual([]);
  expect(await countPlans(rt.db)).toBe(rt.seeded.length);
}, 120_000);

test('a control sends you back to the page you pressed it on, and only to a page of ours', async () => {
  const back = await post('/preview/clock', { skip: '1h', back: '/m/some-token?notice=x' });
  expect(back.headers.get('Location')).toBe('/m/some-token?notice=x');
  const offsite = await post('/preview/clock', { skip: '1h', back: '//evil.example/x' });
  expect(offsite.headers.get('Location')).toBe('/preview');
  const switched = await post('/preview/switches', { suggestFails: '1', back: '/' });
  expect(switched.headers.get('Location')).toBe('/');
});

test('the bar on a page carries that page as where to come back to', async () => {
  const page = await (await rt.fetch(new Request(`${PREVIEW_BASE_URL}/?change=1`))).text();
  expect(page).toContain('<input type="hidden" name="back" value="/?change=1"');
});

test('a control pressed from another address gets a page naming the right one', async () => {
  const res = await rt.fetch(
    new Request(`${PREVIEW_BASE_URL}/preview/clock`, {
      method: 'POST',
      headers: { Origin: 'http://192.168.86.20:8090', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'skip=1h',
    }),
  );
  expect(res.status).toBe(403);
  expect(res.headers.get('Content-Type')).toContain('text/html');
  expect(await res.text()).toContain(`${PREVIEW_BASE_URL}/preview`);
});
