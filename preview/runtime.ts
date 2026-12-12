import { fileURLToPath } from 'node:url';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { Worker } from '@temporalio/worker';
import { Hono } from 'hono';
import { csrf } from 'hono/csrf';
import { HTTPException } from 'hono/http-exception';
import type { HtmlEscapedString } from 'hono/utils/html';
import { createDb, type Db } from '../src/db/client.ts';
import { createActivities } from '../src/temporal/activities.ts';
import { createPlanWorkflows, TASK_QUEUE } from '../src/temporal/client.ts';
import { createApp } from '../src/web/app.ts';
import { responseHeaders } from '../src/web/headers.ts';
import { layout } from '../src/web/views/layout.ts';
import { resetDb } from '../tests/support/db.ts';
import { fakeEmail, fakeSuggest } from '../tests/support/fakes.ts';
import { loadFixture } from '../tests/support/fixtures.ts';
import { createClock, serverNow, type PreviewClock } from './clock.ts';
import { createOutbox } from './outbox.ts';
import { scenarios } from './scenarios/index.ts';
import type { Scenario } from './scenarios/scenario.ts';
import { previewRoutes } from './routes.ts';
import { previewSuggest } from './suggest.ts';
import { barHtml, wrongAddressPage } from './views/bar.ts';

export type RuntimeOptions = { databaseUrl: string; scenarioDatabaseUrl: string; baseUrl: string };

/** One seeded plan: what the tour links to and what the seed test checks. Filled in by seed.ts. */
export type SeededPlan = {
  key: string;
  epic: 1 | 2 | 3 | 4 | 5;
  title: string;
  venue: string;
  planId: string;
  publicToken: string;
  manageToken: string;
  checkInToken: string;
  withdrawTokens: Record<string, string>;
  expect: { display: string; emails?: string[] };
};

type Session = {
  env: TestWorkflowEnvironment;
  worker: Worker;
  workerDone: Promise<void>;
  clock: PreviewClock;
  outbox: ReturnType<typeof createOutbox>;
  fakes: { email: ReturnType<typeof fakeEmail>; suggest: ReturnType<typeof fakeSuggest> };
  app: Hono;
};

export type Runtime = {
  fetch(request: Request, env?: unknown): Promise<Response>;
  readonly clock: PreviewClock;
  readonly outbox: ReturnType<typeof createOutbox>;
  readonly fakes: Session['fakes'];
  readonly temporalAddress: string;
  readonly seeded: SeededPlan[];
  readonly db: Db;
  readonly baseUrl: string;
  readonly startUrl: string;
  readonly scenarioDatabaseUrl: string;
  readonly scenarios: Scenario<any>[];
  reset(): Promise<void>;
  stop(): Promise<void>;
};

export const workflowsPath = fileURLToPath(new URL('../src/temporal/workflows.ts', import.meta.url));

/** The preview must never reach a local dev server (the factory's own) on Temporal's default port. */
export function assertNotDefaultTemporal(address: string): void {
  if (/:7233$/.test(address.trim())) throw new Error('refusing Temporal on port 7233');
}

/** A fresh time-skipping Temporal test server, after checking where it listens. */
export async function startTestTemporal(): Promise<TestWorkflowEnvironment> {
  const env = await TestWorkflowEnvironment.createTimeSkipping();
  try {
    assertNotDefaultTemporal(env.address);
  } catch (error) {
    await env.teardown();
    throw error;
  }
  return env;
}

export type Seeder = (rt: Runtime) => Promise<SeededPlan[]>;

export async function startRuntime(options: RuntimeOptions, seeder?: Seeder): Promise<Runtime> {
  const { db, pool } = createDb(options.databaseUrl);
  let session: Session = await startSession(db, options.baseUrl);
  let seeded: SeededPlan[] = [];
  let pending: Promise<void> = Promise.resolve();

  const outer = new Hono();
  outer.use('/preview/*', responseHeaders());
  outer.post('/preview/*', csrf({ origin: options.baseUrl }));
  outer.use('*', async (c, next) => {
    await next();
    if (!c.res.headers.get('Content-Type')?.startsWith('text/html')) return;
    const body = await c.res.text();
    const url = new URL(c.req.url);
    const bar = barHtml({ now: session.clock.now(), outboxCount: session.outbox.entries().length, back: url.pathname + url.search });
    const headers = new Headers(c.res.headers);
    headers.delete('Content-Length');
    c.res = new Response(body.replace('<body>', `<body>${bar}`), { status: c.res.status, headers });
  });

  outer.onError((err, c) => {
    const status = err instanceof HTTPException ? err.status : 500;
    const page = wrongAddressPage(`${options.baseUrl}/preview`, status) as HtmlEscapedString;
    return c.html(layout('Open the preview at its own address', page, { noindex: true }), status);
  });

  const rt: Runtime = {
    async fetch(request, env) {
      await pending;
      return outer.fetch(request, env);
    },
    get clock() {
      return session.clock;
    },
    get outbox() {
      return session.outbox;
    },
    get fakes() {
      return session.fakes;
    },
    get temporalAddress() {
      return session.env.address;
    },
    get seeded() {
      return seeded;
    },
    db,
    baseUrl: options.baseUrl,
    startUrl: `${options.baseUrl}/preview`,
    scenarioDatabaseUrl: options.scenarioDatabaseUrl,
    scenarios,
    reset() {
      const run = pending.then(async () => {
        await stopSession(session);
        await resetDb(db);
        session = await startSession(db, options.baseUrl);
        seeded = seeder ? await seedWithoutWaiting() : [];
      });
      pending = run.catch(() => {});
      return run;
    },
    async stop() {
      await pending;
      await stopSession(session);
      await pool.end();
    },
  };

  // The seed drives rt.fetch, which waits on `pending`; it runs inside reset's chain, so it goes straight to the app.
  const seedWithoutWaiting = () => seeder!({ ...rt, fetch: (request, env) => outer.fetch(request, env) } as Runtime);

  outer.route('/preview', previewRoutes(rt));
  outer.all('*', (c) => session.app.fetch(c.req.raw, c.env));

  if (seeder) seeded = await seedWithoutWaiting();
  return rt;
}

async function startSession(db: Db, baseUrl: string): Promise<Session> {
  const env = await startTestTemporal();
  const clock = await createClock(env);
  const fakes = { email: fakeEmail(), suggest: fakeSuggest(loadFixture('good')) };
  const outbox = createOutbox(fakes.email, serverNow(env));
  const worker = await Worker.create({
    connection: env.nativeConnection,
    taskQueue: TASK_QUEUE,
    workflowsPath,
    activities: createActivities({ db, sendEmail: outbox.send, baseUrl, now: serverNow(env) }),
  });
  const workerDone = worker.run();
  const app = createApp(
    {
      db,
      now: clock.now,
      suggestPlanCall: previewSuggest(fakes.suggest.call, clock.now),
      sendEmail: outbox.send,
      planWorkflows: createPlanWorkflows(env.client),
    },
    { baseUrl },
  );
  return { env, worker, workerDone, clock, outbox, fakes, app };
}

async function stopSession(session: Session): Promise<void> {
  session.worker.shutdown();
  await session.workerDone;
  await session.env.teardown();
}
