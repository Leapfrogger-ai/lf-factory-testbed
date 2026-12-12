import { Worker } from '@temporalio/worker';
import { eq, gt } from 'drizzle-orm';
import { createDb } from '../../src/db/client.ts';
import { commits, events, plans } from '../../src/db/schema.ts';
import { callOff } from '../../src/domain/plans.ts';
import { localDateTime, localOn } from '../../src/domain/time.ts';
import { createActivities } from '../../src/temporal/activities.ts';
import { createPlanWorkflows, TASK_QUEUE } from '../../src/temporal/client.ts';
import { createApp } from '../../src/web/app.ts';
import { resetDb } from '../../tests/support/db.ts';
import { fakeEmail, fakeSuggest } from '../../tests/support/fakes.ts';
import { loadFixture } from '../../tests/support/fixtures.ts';
import { createClock, serverNow } from '../clock.ts';
import { createOutbox } from '../outbox.ts';
import { startTestTemporal, workflowsPath, type Runtime } from '../runtime.ts';
import { previewSuggest } from '../suggest.ts';
import { scenarios } from './index.ts';
import type { Person, PublishedPlan, Scenario, ScenarioContext } from './scenario.ts';
import { emailText, eventText, historyEntries, sortTimeline, type TimelineEntry } from './timeline.ts';

export type RunResult = {
  n: number;
  scenarioId: string;
  title: string;
  input: Record<string, unknown>;
  entries: TimelineEntry[];
  startedAt: Temporal.Instant;
  pages: { public: string; manage: string };
  error?: string;
};

const CREATOR: Person = { name: 'Ana Reyes', email: 'ana@example.test' };
const NAMES = ['Ben', 'Cara', 'Dev', 'Eli', 'Fay', 'Gus', 'Hal', 'Ivy', 'Jo', 'Kai', 'Lu', 'Max', 'Nia', 'Oz', 'Pia', 'Quin', 'Ray', 'Sam', 'Tess'];
const KEEP = 20;

/** Runs scenarios one at a time, each on its own Temporal test server and the scenario database, and keeps the last 20. */
export function createScenarioRunner(rt: Pick<Runtime, 'scenarioDatabaseUrl' | 'baseUrl'>) {
  const runs: RunResult[] = [];
  let count = 0;
  let queue: Promise<unknown> = Promise.resolve();

  /** Runs it, whatever fails: a failed setup or run is still a result, and every resource is released. */
  async function execute(scenario: Scenario<any>, input: Record<string, unknown>): Promise<RunResult> {
    const cleanups: (() => unknown)[] = [];
    try {
      return await executeIn(scenario, input, cleanups);
    } catch (error) {
      return {
        n: ++count,
        scenarioId: scenario.id,
        title: scenario.title,
        input,
        entries: [],
        startedAt: Temporal.Now.instant(),
        pages: { public: '', manage: '' },
        error: error instanceof Error ? error.message : 'the run could not start',
      };
    } finally {
      // Last made, first released; one failing step doesn't keep the others from running.
      for (const cleanup of cleanups.reverse()) {
        try {
          await cleanup();
        } catch {
          // already gone, or failed: nothing more to do here
        }
      }
    }
  }

  async function executeIn(
    scenario: Scenario<any>,
    input: Record<string, unknown>,
    cleanups: (() => unknown)[],
  ): Promise<RunResult> {
    const { db, pool } = createDb(rt.scenarioDatabaseUrl);
    cleanups.push(() => pool.end());
    await resetDb(db);
    const env = await startTestTemporal();
    cleanups.push(() => env.teardown());
    const clock = await createClock(env);
    const email = fakeEmail();
    const outbox = createOutbox(email, serverNow(env));
    const entries: TimelineEntry[] = [];
    let seq = 0;
    const add = (at: Temporal.Instant, source: TimelineEntry['source'], text: string) => entries.push({ at, source, text, seq: seq++ });

    let lastEventId = 0;
    /** Puts the events rows written since the last call on the timeline, at `at`. */
    const stamp = async (at: Temporal.Instant) => {
      const rows = await db
        .select({ id: events.id, type: events.type, data: events.data, name: commits.name })
        .from(events)
        .leftJoin(commits, eq(commits.id, events.commitId))
        .where(gt(events.id, lastEventId))
        .orderBy(events.id);
      for (const row of rows) {
        lastEventId = Math.max(lastEventId, row.id);
        const text = eventText(row);
        if (text) add(at, 'event', text);
      }
    };

    const real = createActivities({ db, sendEmail: outbox.send, baseUrl: rt.baseUrl, now: serverNow(env) });
    const activities = Object.fromEntries(
      Object.entries(real).map(([name, fn]) => [
        name,
        async (...args: unknown[]) => {
          const at = await serverNow(env)();
          try {
            return await (fn as (...a: unknown[]) => Promise<unknown>)(...args);
          } finally {
            await stamp(at);
          }
        },
      ]),
    ) as typeof real;
    const worker = await Worker.create({ connection: env.nativeConnection, taskQueue: TASK_QUEUE, workflowsPath, activities });
    const workerDone = worker.run();
    cleanups.push(async () => {
      worker.shutdown();
      await workerDone;
    });
    const app = createApp(
      {
        db,
        now: clock.now,
        suggestPlanCall: previewSuggest(fakeSuggest(loadFixture('good')).call, clock.now),
        sendEmail: outbox.send,
        planWorkflows: createPlanWorkflows(env.client),
      },
      { baseUrl: rt.baseUrl },
    );
    const post = async (path: string, data: Record<string, string>) => {
      const res = await app.request(path, {
        method: 'POST',
        headers: { 'Sec-Fetch-Site': 'same-origin', 'X-Real-IP': '10.7.0.1', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(data).toString(),
      });
      if (res.status >= 400) throw new Error(`${path.split('/')[1]} answered ${res.status}`);
      return res;
    };
    /** Records what you did, does it, then puts what it wrote on the timeline at the moment it started. */
    const act = async (text: string, action: () => Promise<unknown>) => {
      const at = clock.now();
      add(at, 'action', `You: ${text}`);
      await action();
      await stamp(at);
    };

    const startedAt = clock.now();
    let published: PublishedPlan | undefined;
    let finished = false;
    const plan = () => {
      if (!published) throw new Error('publish a plan first');
      return published;
    };
    const finish = async () => {
      if (finished || !published) return;
      finished = true;
      await env.client.workflow.getHandle(`plan-${published.planId}`).result();
      await clock.sync();
    };
    const ctx: ScenarioContext = {
      clock,
      db,
      email,
      creator: CREATOR,
      people: (count) => NAMES.slice(0, count).map((name) => ({ name, email: `${name.toLowerCase()}@example.test` })),
      at: (days, hour) => localDateTime(localOn(startedAt, hour, days)),
      inHours: (hours) => {
        const at = clock.now().add({ hours }).round({ smallestUnit: 'minute', roundingIncrement: 5, roundingMode: 'ceil' });
        return localDateTime(at);
      },
      async publish({ minimum, when, deadline }) {
        await act(`publish a plan for ${when.date} ${when.time}, minimum ${minimum}`, () =>
          post('/plans', {
            city: 'Oakland',
            area: 'Rockridge',
            timeWindow: 'this week',
            format: 'coffee',
            venue: 'Highwire Coffee Roasters',
            date: when.date,
            time: when.time,
            minimum: String(minimum),
            deadlineDate: deadline?.date ?? '',
            deadlineTime: deadline?.time ?? '',
            name: CREATOR.name,
            email: CREATOR.email,
          }),
        );
        const [row] = await db.select().from(plans);
        if (!row) throw new Error('the plan was not published');
        published = { planId: row.id, publicToken: row.publicToken, manageToken: row.manageToken, checkInToken: row.checkInToken };
        return published;
      },
      commit: (person) => act(`${person.name} commits`, () => post(`/p/${plan().publicToken}/commit`, person)),
      callOff: () => act('the creator calls it off', () => post(`/m/${plan().manageToken}/call-off`, {})),
      callOffWithoutSignal: () =>
        act('the creator calls it off, but the signal to the workflow is lost', () => callOff({ db, now: clock.now }, plan().manageToken)),
      skip: async (ms, why) => {
        add(clock.now(), 'action', `Skip ahead: ${why}`);
        await clock.skip(ms);
      },
      finish,
      answerCheckIn: async (question, answer) => {
        await finish();
        await act(`the creator answers "${question}": ${answer}`, async () =>
          post(`/c/${plan().checkInToken}/${question}/${answer}`, {}),
        );
      },
      note: (text) => add(clock.now(), 'action', text),
      planState: async () => (await db.select({ state: plans.state }).from(plans).where(eq(plans.id, plan().planId)))[0]!.state,
      plan,
    };

    const result: RunResult = {
      n: ++count,
      scenarioId: scenario.id,
      title: scenario.title,
      input,
      entries: [],
      startedAt,
      pages: { public: '', manage: '' },
    };
    try {
      await scenario.run(ctx, input);
      await finish();
      if (published) {
        const handle = env.client.workflow.getHandle(`plan-${published.planId}`);
        for (const e of historyEntries((await handle.fetchHistory()).events ?? [])) add(e.at, 'workflow', e.text);
        result.pages = {
          public: await (await app.request(`/p/${published.publicToken}`)).text(),
          manage: await (await app.request(`/m/${published.manageToken}`)).text(),
        };
      }
    } catch (error) {
      result.error = error instanceof Error ? error.message : 'the run failed';
    } finally {
      for (const e of outbox.entries().reverse()) add(e.at, 'email', emailText(e));
    }
    result.entries = sortTimeline(entries);
    return result;
  }

  return {
    /** Validates the form input; runs it, or returns the messages to show. */
    run(id: string, raw: Record<string, string>): Promise<RunResult | { errors: string[] }> {
      const scenario = scenarios.find((s) => s.id === id);
      if (!scenario) return Promise.resolve({ errors: ['No such scenario'] });
      // A field left out takes the form's default.
      const values = { ...Object.fromEntries(scenario.fields.map((f) => [f.name, f.value])), ...raw };
      const parsed = scenario.inputs.safeParse(values);
      if (!parsed.success) return Promise.resolve({ errors: parsed.error.issues.map((i) => i.message) });
      const next = queue.then(() => execute(scenario, parsed.data as Record<string, unknown>));
      queue = next.catch(() => {});
      return next.then((result) => {
        runs.unshift(result);
        runs.length = Math.min(runs.length, KEEP);
        return result;
      });
    },
    get: (n: number) => runs.find((r) => r.n === n),
    list: () => [...runs],
  };
}

