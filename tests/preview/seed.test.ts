import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { checkInAnswers } from '../../src/db/schema.ts';
import { displayState } from '../../src/domain/plan-rules.ts';
import { countPlans, loadPublicPlan } from '../../src/domain/plans.ts';
import type { Runtime } from '../../preview/runtime.ts';
import { seed } from '../../preview/seed.ts';
import { nextSaturday } from '../../preview/suggest.ts';
import { planForm } from '../support/builders.ts';
import { PREVIEW_BASE_URL, sameOrigin, testRuntime } from './support.ts';

let rt: Runtime;
beforeAll(async () => {
  rt = await testRuntime(seed);
}, 300_000);
afterAll(async () => {
  await rt?.stop();
});

const plan = (key: string) => {
  const found = rt.seeded.find((p) => p.key === key);
  if (!found) throw new Error(`no seeded plan ${key}`);
  return found;
};
const kindsFor = (key: string) =>
  rt.outbox
    .entries()
    .filter((e) => e.planId === plan(key).planId && e.status === 'sent')
    .map((e) => e.kind);

test('the seed covers the planned states', () => {
  expect(rt.seeded.map((p) => p.key).sort()).toEqual(
    [
      'called-off-after-on',
      'called-off-early',
      'check-in-did-not-happen',
      'check-in-happened',
      'check-in-waiting',
      'from-old',
      'happening-now',
      'missed-minimum',
      'on-24h-sent',
      'on-early',
      'on-morning-sent',
      'open-alone',
      'open-one-short',
      'open-withdrawn',
      'rejected-email',
      'too-late',
    ].sort(),
  );
});

test('every seeded plan shows its expected display state', async () => {
  const now = rt.clock.now();
  const actual: Record<string, string> = {};
  const expected: Record<string, string> = {};
  for (const p of rt.seeded) {
    const shown = await loadPublicPlan(rt.db, p.publicToken);
    actual[p.key] = shown ? displayState(shown, now) : 'missing';
    expected[p.key] = p.expect.display;
  }
  expect(actual).toEqual(expected);
});

test('the reminder plans got their reminders, and only those due', () => {
  expect(kindsFor('on-early')).not.toContain('reminder_24h');
  expect(kindsFor('on-24h-sent')).toContain('reminder_24h');
  expect(kindsFor('on-24h-sent')).not.toContain('reminder_morning');
  expect(kindsFor('on-morning-sent')).toEqual(expect.arrayContaining(['confirmed', 'reminder_24h', 'reminder_morning']));
  expect(kindsFor('check-in-waiting')).toContain('check_in');
  expect(kindsFor('missed-minimum')).toContain('not_this_time');
  expect(kindsFor('called-off-after-on')).toContain('not_this_time');
});

test('an email sent by a timer during a skip is stamped with the time it fired, not the time the skip began', async () => {
  const shown = (await loadPublicPlan(rt.db, plan('on-24h-sent').publicToken))!;
  const due = shown.gatheringAt.subtract({ hours: 24 }).epochMilliseconds;
  const reminder = rt.outbox.entries().find((e) => e.planId === plan('on-24h-sent').planId && e.kind === 'reminder_24h')!;
  expect(Math.abs(reminder.at.epochMilliseconds - due)).toBeLessThan(60_000);
});

test('check-in answers are recorded', async () => {
  const answers = async (key: string) =>
    (await rt.db.select().from(checkInAnswers).where(eq(checkInAnswers.planId, plan(key).planId)))
      .map((a) => `${a.question}=${a.answer}`)
      .sort();
  expect(await answers('check-in-waiting')).toEqual([]);
  expect(await answers('check-in-happened')).toEqual(['attended=true', 'happened=true']);
  expect(await answers('check-in-did-not-happen')).toEqual(['happened=false']);
});

test('the rejected address shows rejected and the other committers sent', () => {
  const entries = rt.outbox.entries().filter((e) => e.planId === plan('rejected-email').planId && e.kind === 'confirmed');
  expect(entries.filter((e) => e.status === 'rejected')).toHaveLength(1);
  expect(entries.filter((e) => e.status === 'sent').length).toBeGreaterThanOrEqual(2);
});

test('the too-late plan has gathered, so a call-off is refused with the notice', async () => {
  const res = await rt.fetch(
    new Request(`${PREVIEW_BASE_URL}/m/${plan('too-late').manageToken}/call-off`, { method: 'POST', headers: sameOrigin }),
  );
  expect(res.headers.get('Location')).toContain('notice=too-late');
});

test('every plan count matches the seed', async () => {
  expect(await countPlans(rt.db)).toBe(rt.seeded.length);
});

test('a fourth publish from one IP in an hour is rate-limited, and +1 hour lets the next through', async () => {
  const publish = () =>
    rt.fetch(
      new Request(`${PREVIEW_BASE_URL}/plans`, {
        method: 'POST',
        headers: { ...sameOrigin, 'X-Real-IP': '10.9.9.9', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(planForm({ date: nextSaturday(rt.clock.now()), time: '18:00' })).toString(),
      }),
    );
  for (let i = 0; i < 3; i++) expect((await publish()).status).toBe(303);
  expect((await publish()).status).toBe(429);
  await rt.clock.skip(3_600_000);
  expect((await publish()).status).toBe(303);
}, 60_000);
