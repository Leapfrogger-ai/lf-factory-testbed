import { fileURLToPath } from 'node:url';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { Worker } from '@temporalio/worker';
import { Hono } from 'hono';
import { csrf } from 'hono/csrf';
import { HTTPException } from 'hono/http-exception';
import { createDb, type Db } from '../src/db/client.ts';
import { createActivities } from '../src/temporal/activities.ts';
import { createPlanWorkflows, TASK_QUEUE } from '../src/temporal/client.ts';
import { createApp } from '../src/web/app.ts';
import { responseHeaders } from '../src/web/headers.ts';
import { layout } from '../src/web/views/layout.ts';
import { fakeEmail, fakeSuggest } from '../tests/support/fakes.ts';
import { loadFixture } from '../tests/support/fixtures.ts';
import { createClock, serverNow, type PreviewClock } from './clock.ts';
import { createOutbox } from './outbox.ts';
import { previewRoutes } from './routes.ts';
import { previewSuggest } from './suggest.ts';
import { cornerHtml, PREVIEW_STYLESHEET, wrongAddressPage } from './views.ts';

export type RuntimeOptions = { databaseUrl: string; baseUrl: string };

export type Runtime = {
  fetch(request: Request, env?: unknown): Promise<Response>;
  readonly clock: PreviewClock;
  readonly outbox: ReturnType<typeof createOutbox>;
  readonly fakes: { email: ReturnType<typeof fakeEmail>; suggest: ReturnType<typeof fakeSuggest> };
  readonly temporalAddress: string;
  readonly db: Db;
  readonly baseUrl: string;
  readonly startUrl: string;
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

/** calvin itself on fakes, with the preview's inbox and clock under /preview. */
export async function startRuntime(options: RuntimeOptions): Promise<Runtime> {
  const { baseUrl } = options;
  const { db, pool } = createDb(options.databaseUrl);
  const env = await startTestTemporal();
  const clock = await createClock(env);
  const fakes = { email: fakeEmail(), suggest: fakeSuggest(loadFixture('good')) };
  const outbox = createOutbox(fakes.email, serverNow(env));
  const worker = await Worker.create({
    connection: env.nativeConnection,
    taskQueue: TASK_QUEUE,
    workflowsPath,
    // Activities stamp times with the test server's clock: during a skip it is ahead of clock.now().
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

  const outer = new Hono();
  // calvin's forms only post from the base URL (its csrf check), so a page reached at any other address
  // (localhost, the machine's name) moves there first. A form already posted elsewhere goes to the home page.
  const baseOrigin = new URL(baseUrl).origin;
  outer.use('*', async (c, next) => {
    const url = new URL(c.req.url);
    if (url.origin === baseOrigin) return next();
    const reading = c.req.method === 'GET' || c.req.method === 'HEAD';
    return reading ? c.redirect(`${baseUrl}${url.pathname}${url.search}`, 302) : c.redirect(`${baseUrl}/`, 303);
  });
  outer.use('/preview/*', responseHeaders());
  outer.post('/preview/*', csrf({ origin: baseUrl }));
  // Every page gets the preview's stylesheet; calvin's own pages also get one small link to the inbox, and nothing else.
  outer.use('*', async (c, next) => {
    await next();
    if (!c.res.headers.get('Content-Type')?.startsWith('text/html')) return;
    const ours = c.req.path === '/preview' || c.req.path.startsWith('/preview/');
    let body = (await c.res.text()).replace('</head>', `${PREVIEW_STYLESHEET}</head>`);
    if (!ours) body = body.replace('</body>', `${cornerHtml(outbox.count())}</body>`);
    const headers = new Headers(c.res.headers);
    headers.delete('Content-Length');
    c.res = new Response(body, { status: c.res.status, headers });
  });
  outer.onError((err, c) => {
    const status = err instanceof HTTPException ? err.status : 500;
    return c.html(layout('Open the preview at its own address', wrongAddressPage(`${baseUrl}/`, status), { noindex: true }), status);
  });
  const rt: Runtime = {
    fetch: async (request, env) => outer.fetch(request, env),
    clock,
    outbox,
    fakes,
    temporalAddress: env.address,
    db,
    baseUrl,
    startUrl: `${baseUrl}/`,
    async stop() {
      worker.shutdown();
      await workerDone;
      await env.teardown();
      await pool.end();
    },
  };
  outer.route('/preview', previewRoutes(rt));
  outer.all('*', (c) => app.fetch(c.req.raw, c.env));
  return rt;
}
