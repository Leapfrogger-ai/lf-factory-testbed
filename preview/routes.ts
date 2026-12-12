import { readFileSync } from 'node:fs';
import { Hono } from 'hono';
import { layout } from '../src/web/views/layout.ts';
import { nextEvent } from './next-event.ts';
import type { Runtime } from './runtime.ts';
import { inboxPage, previewPage } from './views.ts';

const css = readFileSync(new URL('./static/preview.css', import.meta.url), 'utf8');

const HOUR_MS = 3_600_000;

/** Everything under /preview: the inbox and skip ahead. */
export function previewRoutes(rt: Runtime): Hono {
  const routes = new Hono();
  routes.get('/static/preview.css', (c) => c.body(css, 200, { 'Content-Type': 'text/css; charset=utf-8' }));

  routes.get('/', async (c) => {
    const page = previewPage({ now: rt.clock.now(), next: await nextEvent(rt.db, rt.clock.now()), recipients: rt.outbox.recipients() });
    return c.html(layout('Inbox and time', page, { noindex: true }));
  });

  routes.get('/inbox', (c) => {
    const to = c.req.query('to')?.trim() ?? '';
    return c.html(layout(`Inbox: ${to}`, inboxPage({ to, entries: rt.outbox.entriesTo(to), baseUrl: rt.baseUrl }), { noindex: true }));
  });

  routes.post('/clock', async (c) => {
    const body = await c.req.parseBody();
    const skip = typeof body.skip === 'string' ? body.skip : '';
    if (skip === '1h') await rt.clock.skip(HOUR_MS);
    else if (skip === '1d') await rt.clock.skip(24 * HOUR_MS);
    else if (skip === 'next') {
      const next = await nextEvent(rt.db, rt.clock.now());
      // A second past it, so the timer has fired and its emails are in before the page reloads. An absolute target,
      // so a second tap while this one runs finds itself already there.
      if (next) await rt.clock.skipUntil(next.at.add({ seconds: 1 }));
    }
    return c.redirect('/preview', 303);
  });

  return routes;
}
