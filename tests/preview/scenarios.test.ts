import { afterAll, beforeAll, expect, test } from 'vitest';
import { countPlans } from '../../src/domain/plans.ts';
import type { Runtime } from '../../preview/runtime.ts';
import { createScenarioRunner, type RunResult } from '../../preview/scenarios/runner.ts';
import { PREVIEW_BASE_URL, sameOrigin, testRuntime } from './support.ts';

let rt: Runtime;
let runner: ReturnType<typeof createScenarioRunner>;
beforeAll(async () => {
  rt = await testRuntime();
  runner = createScenarioRunner(rt);
}, 180_000);
afterAll(async () => {
  await rt?.stop();
});

async function run(id: string, input: Record<string, string> = {}): Promise<RunResult> {
  const outcome = await runner.run(id, input);
  if ('errors' in outcome) throw new Error(`invalid input: ${JSON.stringify(outcome.errors)}`);
  expect(outcome.error).toBeUndefined();
  return outcome;
}

/** Each text, found in order in the timeline (each search starts after the previous match). */
function expectInOrder(result: RunResult, texts: string[]): void {
  const lines = result.entries.map((e) => e.text);
  let from = 0;
  for (const text of texts) {
    const at = lines.findIndex((line, i) => i >= from && line.includes(text));
    expect(at, `"${text}" after line ${from} in:\n${lines.join('\n')}`).toBeGreaterThanOrEqual(0);
    from = at + 1;
  }
}

const texts = (result: RunResult) => result.entries.map((e) => e.text);

test('whole life: publish, confirm, its emails, both reminders, check-in, answer, in order', async () => {
  const result = await run('whole-life', { minimum: '3', committers: '2', daysUntil: '3', hour: '18', happened: 'yes' });
  expectInOrder(result, [
    'Plan published',
    'Plan confirmed',
    'Email confirmed to',
    'Email reminder_24h to',
    'Email reminder_morning to',
    'Email check_in to ana@example.test',
    'Workflow completed',
    'Check-in answered: happened = yes',
  ]);
  for (let i = 1; i < result.entries.length; i++) {
    expect(Temporal.Instant.compare(result.entries[i - 1]!.at, result.entries[i]!.at)).toBeLessThanOrEqual(0);
  }
  expect(result.pages.public).toContain('<html');
  expect(result.pages.manage).toContain('<html');
}, 120_000);

test('misses minimum: called off at the deadline, and "Not this time" to each committer', async () => {
  const result = await run('misses-minimum', { minimum: '4', committers: '1' });
  expectInOrder(result, ['Plan published', 'Timer fired', 'Called off: missed its minimum at the deadline', 'Email not_this_time to']);
  expect(texts(result).filter((t) => t.startsWith('Email not_this_time to') && !t.includes('—'))).toHaveLength(2);
}, 120_000);

test('send fails once: the failed attempt, the retry, then the email sent', async () => {
  const result = await run('send-fails', { mode: 'fail-once' });
  expectInOrder(result, ['Email confirmed to cara@example.test — failed', 'attempt 2', 'Email confirmed to cara@example.test']);
}, 120_000);

test('rejected address: that email rejected, the others sent', async () => {
  const result = await run('send-fails', { mode: 'reject' });
  expect(texts(result)).toContain('Email confirmed to cara@example.test — rejected (not retried)');
  expect(texts(result)).toContain('Email confirmed to ben@example.test');
  expect(texts(result)).toContain('Email confirmed to ana@example.test');
}, 120_000);

test('lost call-off signal: no signal arrives, and "Not this time" still goes out', async () => {
  const result = await run('lost-call-off');
  expect(texts(result).some((t) => t.includes('Signal calledOff'))).toBe(false);
  expectInOrder(result, ['Called off by the creator', 'Email not_this_time to']);
}, 120_000);

test('short notice (gathering in 5 hours): no 24-hour reminder', async () => {
  const result = await run('short-notice', { hoursUntil: '5' });
  expect(texts(result).some((t) => t.startsWith('Email reminder_24h'))).toBe(false);
  expectInOrder(result, ['Plan published', 'Plan confirmed', 'Email confirmed to', 'Workflow completed']);
}, 120_000);

test('a late committer gets "It\'s on", then each reminder, in order', async () => {
  const result = await run('late-committer', { hoursAfter: '6' });
  expectInOrder(result, [
    'Email confirmed to late@example.test',
    'Email reminder_24h to late@example.test',
    'Email reminder_morning to late@example.test',
  ]);
}, 120_000);

test('the creator calls it off after confirmation: everyone else hears, and nothing follows', async () => {
  const result = await run('creator-calls-off', { when: 'after-confirmed' });
  expectInOrder(result, ['Plan confirmed', 'Called off by the creator', 'Signal calledOff received', 'Email not_this_time to ben@example.test']);
  expect(texts(result).some((t) => t.startsWith('Email not_this_time to ana@example.test'))).toBe(false);
  expect(texts(result).some((t) => t.startsWith('Email reminder_24h'))).toBe(false);
}, 120_000);

test('whole life below its minimum: no check-in answer is pretended', async () => {
  const result = await run('whole-life', { minimum: '4', committers: '1' });
  expect(texts(result).some((t) => t.includes('answers'))).toBe(false);
  expectInOrder(result, ['Called off: missed its minimum at the deadline', 'Workflow completed']);
}, 120_000);

test('a run whose setup fails is listed with its error, not thrown away', async () => {
  const broken = createScenarioRunner({ scenarioDatabaseUrl: 'postgres://nobody:nothing@127.0.0.1:1/none', baseUrl: PREVIEW_BASE_URL });
  const outcome = await broken.run('misses-minimum', {});
  expect('errors' in outcome).toBe(false);
  expect((outcome as RunResult).error).toBeTruthy();
  expect(broken.list()).toHaveLength(1);
}, 60_000);

test('bad input re-renders the form with 422 and the message, and runs nothing', async () => {
  const res = await rt.fetch(
    new Request(`${PREVIEW_BASE_URL}/preview/scenarios/whole-life`, {
      method: 'POST',
      headers: { ...sameOrigin, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'minimum=0&committers=2&daysUntil=3&hour=18&happened=yes',
    }),
  );
  expect(res.status).toBe(422);
  expect(await res.text()).toContain('Minimum: at least 2');
});

test('a run from the page shows its timeline and both pages', async () => {
  const res = await rt.fetch(
    new Request(`${PREVIEW_BASE_URL}/preview/scenarios/misses-minimum`, {
      method: 'POST',
      headers: { ...sameOrigin, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'minimum=3&committers=0',
    }),
  );
  expect(res.status).toBe(303);
  const page = await (await rt.fetch(new Request(new URL(res.headers.get('Location')!, PREVIEW_BASE_URL)))).text();
  expect(page).toContain('class="timeline"');
  expect(page.match(/<iframe sandbox/g)).toHaveLength(2);
  expect(page).toContain('T+');
}, 120_000);

test("a run doesn't touch the browsing database", async () => {
  expect(await countPlans(rt.db)).toBe(rt.seeded.length);
});

test('the scenarios page lists every scenario with its form', async () => {
  const page = await (await rt.fetch(new Request(`${PREVIEW_BASE_URL}/preview/scenarios`))).text();
  for (const id of ['whole-life', 'misses-minimum', 'creator-calls-off', 'late-committer', 'send-fails', 'lost-call-off', 'short-notice']) {
    expect(page).toContain(`action="/preview/scenarios/${id}"`);
  }
});
