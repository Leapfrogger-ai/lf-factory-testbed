import { sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { publishPlan, testDeps } from '../../tests/support/builders.ts';
import { resetDb, testDb } from '../../tests/support/db.ts';
import { loadFixture } from '../../tests/support/fixtures.ts';
import { suggest } from '../suggest/suggest.ts';
import { commitFormSchema } from '../web/forms.ts';
import { callOff, commit, loadPlan, recordCheckInAnswer, resolveDeadline, withdraw } from './plans.ts';
import { recordSuggestion } from './suggestions.ts';

// Every time calvin stores comes from its own clock (deps.now), never from Postgres's now() or the machine's.
// The clock here is weeks away from wall time, so a wall-clock stamp can't pass by accident.

const { db, pool } = testDb();
beforeEach(() => resetDb(db));
afterAll(() => pool.end());

const T0 = Temporal.Instant.from('2026-11-09T18:00:00Z');
const T1 = Temporal.Instant.from('2026-11-10T09:30:00Z');
const T2 = Temporal.Instant.from('2026-11-11T07:15:00Z');

function clockAt(start: Temporal.Instant) {
  let at = start;
  return { now: () => at, set: (next: Temporal.Instant) => void (at = next) };
}

const iso = (value: unknown) => (value === null ? null : new Date(value as string).toISOString());
const instant = (t: Temporal.Instant) => new Date(t.epochMilliseconds).toISOString();

async function rows(query: ReturnType<typeof sql>) {
  return (await db.execute(query)).rows as Record<string, unknown>[];
}

const form = (name: string, email: string) => commitFormSchema.parse({ name, email });

describe('the schema still accepts the previous release', () => {
  // Migrations run before a new version starts, and the old version serves until the new one is healthy (ADR 0006);
  // a rollback restores old code over the new schema. The old code gives no times, so the defaults must stay until a
  // later release drops them.
  it('a row inserted without a time, as the previous release does, still gets one', async () => {
    const result = await db.execute(sql`
      insert into suggestions (city, area, time_window, outcome, failure_reason, latency_ms)
      values ('Oakland', 'Rockridge', 'soon', 'failed', 'timeout', 1) returning created_at`);
    expect(result.rows[0]?.created_at).not.toBeNull();
  });
});

describe('times stored by the domain come from deps.now', () => {
  it('publish and commit stamp the plan, commits and events at deps.now', async () => {
    const clock = clockAt(T0);
    const deps = testDeps({ now: clock.now });
    const { planId, publicToken } = await publishPlan(deps, { minimum: '3' });
    clock.set(T1);
    await commit(deps, publicToken, form('Mia Chen', 'mia@example.test'));

    const [plan] = await rows(sql`select created_at from plans where id = ${planId}`);
    expect(iso(plan!.created_at)).toBe(instant(T0));
    const commits = await rows(sql`select created_at, updated_at from commits where plan_id = ${planId} order by created_at`);
    expect(commits.map((c) => [iso(c.created_at), iso(c.updated_at)])).toEqual([
      [instant(T0), instant(T0)],
      [instant(T1), instant(T1)],
    ]);
    const events = await rows(sql`select type, created_at from events where plan_id = ${planId} order by id`);
    expect(events.map((e) => [e.type, iso(e.created_at)])).toEqual([
      ['plan.published', instant(T0)],
      ['commit.added', instant(T0)],
      ['commit.added', instant(T1)],
    ]);
  });

  it('withdrawing and rejoining stamp updated_at at deps.now', async () => {
    const clock = clockAt(T0);
    const deps = testDeps({ now: clock.now });
    const { planId, publicToken, manageToken } = await publishPlan(deps, { minimum: '4' });
    await commit(deps, publicToken, form('Mia Chen', 'mia@example.test'));
    const plan = await loadPlan(db, manageToken);
    const token = plan!.commits.find((c) => !c.isCreator)!.withdrawToken;

    clock.set(T1);
    await withdraw(deps, token);
    const [afterWithdraw] = await rows(sql`select updated_at from commits where plan_id = ${planId} and not is_creator`);
    expect(iso(afterWithdraw!.updated_at)).toBe(instant(T1));

    clock.set(T2);
    await commit(deps, publicToken, form('Mia Chen', 'mia@example.test'));
    const [afterRejoin] = await rows(sql`select updated_at from commits where plan_id = ${planId} and not is_creator`);
    expect(iso(afterRejoin!.updated_at)).toBe(instant(T2));
  });

  it('a replaced check-in answer is stamped at deps.now', async () => {
    const clock = clockAt(T0);
    const deps = testDeps({ now: clock.now });
    const { planId, publicToken, manageToken } = await publishPlan(deps, { minimum: '2' });
    await commit(deps, publicToken, form('Mia Chen', 'mia@example.test'));
    const plan = await loadPlan(db, manageToken);
    const [tokenRow] = await rows(sql`select check_in_token from plans where id = ${planId}`);
    expect(plan?.state).toBe('confirmed');

    clock.set(T1);
    await recordCheckInAnswer(deps, tokenRow!.check_in_token as string, 'happened', true);
    clock.set(T2);
    await recordCheckInAnswer(deps, tokenRow!.check_in_token as string, 'happened', false);

    const [answer] = await rows(sql`select answered_at from check_in_answers where plan_id = ${planId}`);
    expect(iso(answer!.answered_at)).toBe(instant(T2));
    const events = await rows(sql`select created_at from events where plan_id = ${planId} and type = 'check_in.answered' order by id`);
    expect(events.map((e) => iso(e.created_at))).toEqual([instant(T1), instant(T2)]);
  });

  it('a creator call-off stamps its event at deps.now', async () => {
    const clock = clockAt(T0);
    const deps = testDeps({ now: clock.now });
    const { planId, manageToken } = await publishPlan(deps);
    clock.set(T1);
    await callOff(deps, manageToken);
    const [event] = await rows(sql`select created_at from events where plan_id = ${planId} and type = 'plan.called_off'`);
    expect(iso(event!.created_at)).toBe(instant(T1));
  });

  it('a deadline call-off is stamped at the instant it is given', async () => {
    const deps = testDeps({ now: clockAt(T0).now });
    const { planId } = await publishPlan(deps);
    await resolveDeadline(db, planId, T2);
    const [plan] = await rows(sql`select called_off_at from plans where id = ${planId}`);
    expect(iso(plan!.called_off_at)).toBe(instant(T2));
    const [event] = await rows(sql`select created_at from events where plan_id = ${planId} and type = 'plan.called_off'`);
    expect(iso(event!.created_at)).toBe(instant(T2));
  });

  it('a recorded suggestion is stamped at deps.now', async () => {
    const deps = testDeps({ now: clockAt(T1).now });
    const input = { city: 'Oakland', area: 'Rockridge', timeWindow: 'next weekend, morning' };
    const result = await suggest(input, { suggestPlanCall: async () => loadFixture('good'), now: deps.now });
    const id = await recordSuggestion(deps, input, result);
    const [row] = await rows(sql`select created_at from suggestions where id = ${id}`);
    expect(iso(row!.created_at)).toBe(instant(T1));
  });
});
