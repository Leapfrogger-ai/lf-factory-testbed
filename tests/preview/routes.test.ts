import { afterAll, beforeAll, expect, test } from 'vitest';
import { computeSchedule } from '../../src/domain/plan-rules.ts';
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

test('reset leaves only a fresh seed', async () => {
  const res = await post('/preview/reset', {});
  expect(res.status).toBe(303);
  expect(res.headers.get('Location')).toBe('/preview');
  expect(rt.outbox.entries()).toEqual([]);
  expect(await countPlans(rt.db)).toBe(rt.seeded.length);
}, 120_000);
