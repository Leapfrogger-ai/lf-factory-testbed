import { readFileSync } from 'node:fs';
import { inArray } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { plans } from '../src/db/schema.ts';
import { computeSchedule } from '../src/domain/plan-rules.ts';
import type { Runtime } from './runtime.ts';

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

/** Back to the page the control was pressed on, if it's one of ours; else the tour. */
function back(c: Context, baseUrl: string): Response {
  const referer = c.req.header('Referer');
  if (referer?.startsWith(`${baseUrl}/`)) return c.redirect(referer.slice(baseUrl.length), 303);
  return c.redirect('/preview', 303);
}

const field = (body: Record<string, unknown>, name: string) => {
  const value = body[name];
  return typeof value === 'string' ? value.trim() : '';
};

/** Everything under /preview: the tour, outbox, scenarios and controls. */
export function previewRoutes(rt: Runtime): Hono {
  const routes = new Hono();
  routes.get('/static/preview.css', (c) => c.body(css, 200, { 'Content-Type': 'text/css; charset=utf-8' }));

  routes.post('/clock', async (c) => {
    const skip = field(await c.req.parseBody(), 'skip');
    if (skip === '1h') await rt.clock.skip(HOUR_MS);
    else if (skip === '1d') await rt.clock.skip(24 * HOUR_MS);
    else if (skip === 'next') {
      const next = await nextEventAt(rt);
      if (next) await rt.clock.skip(next.epochMilliseconds - rt.clock.now().epochMilliseconds + 1000);
    }
    return back(c, rt.baseUrl);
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
    return back(c, rt.baseUrl);
  });

  return routes;
}
