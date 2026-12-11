import { readFileSync } from 'node:fs';
import { inArray, sql } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { plans } from '../src/db/schema.ts';
import { computeSchedule } from '../src/domain/plan-rules.ts';
import { layout } from '../src/web/views/layout.ts';
import { trialQueries } from '../tests/support/trial-metrics.ts';
import type { Runtime } from './runtime.ts';
import { metricsPage, type MetricResult } from './views/metrics-page.ts';
import { outboxPage } from './views/outbox-page.ts';
import { createScenarioRunner } from './scenarios/runner.ts';
import { runPage, scenariosPage } from './views/scenario-pages.ts';
import { tourPage } from './views/tour-page.ts';

/** Shown as the sender; the preview sends nothing, so this is no real address. */
export const PREVIEW_EMAIL_FROM = 'calvin <plans@send.calvin.example>';

const css = readFileSync(new URL('./static/preview.css', import.meta.url), 'utf8');

const HOUR_MS = 3_600_000;

/** The earliest deadline, reminder or check-in still ahead among open and confirmed plans, or null. */
export async function nextEventAt(rt: Pick<Runtime, 'db' | 'clock'>): Promise<Temporal.Instant | null> {
  const now = rt.clock.now();
  const rows = await rt.db
    .select({ gatheringAt: plans.gatheringAt, deadlineAt: plans.commitDeadlineAt })
    .from(plans)
    .where(inArray(plans.state, ['open', 'confirmed']));
  let next: Temporal.Instant | null = null;
  for (const row of rows) {
    const s = computeSchedule(row.gatheringAt.toTemporalInstant(), row.deadlineAt.toTemporalInstant());
    for (const at of [s.deadlineAt, s.reminder24At, s.reminderMorningAt, s.checkInAt]) {
      if (at === null) continue;
      const instant = Temporal.Instant.from(at);
      if (Temporal.Instant.compare(instant, now) > 0 && (next === null || Temporal.Instant.compare(instant, next) < 0)) {
        next = instant;
      }
    }
  }
  return next;
}

/**
 * Back to the page the control was pressed on (the bar's hidden `back` field; calvin sends no Referer), if it's a
 * path on this site; else the tour. `//host` or `/\\host` would be another site, so they're refused.
 */
function back(c: Context, body: Record<string, unknown>): Response {
  const to = field(body, 'back');
  const ours = to.startsWith('/') && !to.startsWith('//') && !to.startsWith('/\\');
  return c.redirect(ours ? to : '/preview', 303);
}

const field = (body: Record<string, unknown>, name: string) => {
  const value = body[name];
  return typeof value === 'string' ? value.trim() : '';
};

/** Everything under /preview: the tour, outbox, scenarios and controls. */
export function previewRoutes(rt: Runtime): Hono {
  const routes = new Hono();
  routes.get('/static/preview.css', (c) => c.body(css, 200, { 'Content-Type': 'text/css; charset=utf-8' }));

  routes.get('/', (c) =>
    c.html(layout('calvin preview', tourPage({ seeded: rt.seeded, scenarios: rt.scenarios, now: rt.clock.now(), startUrl: rt.startUrl }), { noindex: true })),
  );

  routes.get('/outbox', (c) => {
    const to = c.req.query('to')?.trim() || undefined;
    const planId = c.req.query('plan')?.trim() || undefined;
    const plan = planId ? rt.seeded.find((p) => p.planId === planId) : undefined;
    const entries = rt.outbox.entries().filter((e) => (!to || e.to === to) && (!planId || e.planId === planId));
    const page = outboxPage({
      entries,
      baseUrl: rt.baseUrl,
      emailFrom: PREVIEW_EMAIL_FROM,
      filter: { to, planLabel: planId ? (plan ? plan.venue : 'one plan') : undefined },
    });
    return c.html(layout('Outbox', page, { noindex: true }));
  });

  routes.get('/metrics', async (c) => {
    const results: MetricResult[] = [];
    for (const query of trialQueries()) {
      try {
        const { rows } = await rt.db.execute(sql.raw(query));
        results.push({ sql: query, rows: rows as Record<string, unknown>[] });
      } catch (error) {
        results.push({ sql: query, error: error instanceof Error ? error.message : 'failed' });
      }
    }
    return c.html(layout('Trial metrics', metricsPage(results), { noindex: true }));
  });

  const runner = createScenarioRunner(rt);
  routes.get('/scenarios', (c) =>
    c.html(layout('Scenarios', scenariosPage({ scenarios: rt.scenarios, runs: runner.list() }), { noindex: true })),
  );
  routes.post('/scenarios/:id', async (c) => {
    const id = c.req.param('id');
    const body = await c.req.parseBody();
    const values = Object.fromEntries(Object.entries(body).filter((e): e is [string, string] => typeof e[1] === 'string'));
    const outcome = await runner.run(id, values);
    if ('errors' in outcome) {
      const page = scenariosPage({ scenarios: rt.scenarios, runs: runner.list(), invalid: { id, errors: outcome.errors, values } });
      return c.html(layout('Scenarios', page, { noindex: true }), 422);
    }
    return c.redirect(`/preview/scenarios/runs/${outcome.n}`, 303);
  });
  routes.get('/scenarios/runs/:n', (c) => {
    const run = runner.get(Number(c.req.param('n')));
    if (!run) return c.html(layout('Run not found', scenariosPage({ scenarios: rt.scenarios, runs: runner.list() }), { noindex: true }), 404);
    return c.html(layout(`Run ${run.n}`, runPage(run), { noindex: true }));
  });

  routes.post('/clock', async (c) => {
    const body = await c.req.parseBody();
    const skip = field(body, 'skip');
    if (skip === '1h') await rt.clock.skip(HOUR_MS);
    else if (skip === '1d') await rt.clock.skip(24 * HOUR_MS);
    else if (skip === 'next') {
      const next = await nextEventAt(rt);
      if (next) await rt.clock.skip(next.epochMilliseconds - rt.clock.now().epochMilliseconds + 1000);
    }
    return back(c, body);
  });

  routes.post('/reset', async (c) => {
    await rt.reset();
    return c.redirect('/preview', 303);
  });

  routes.post('/switches', async (c) => {
    const body = await c.req.parseBody();
    if (field(body, 'suggestFails') === '1') rt.fakes.suggest.failWith(new Error('preview: suggestion switched to fail'));
    const failOnce = field(body, 'failOnce');
    if (failOnce) rt.fakes.email.failNextTo(failOnce);
    const reject = field(body, 'reject');
    if (reject) rt.fakes.email.rejectTo(reject);
    return back(c, body);
  });

  return routes;
}
