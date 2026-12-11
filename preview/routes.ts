import { readFileSync } from 'node:fs';
import { Hono } from 'hono';
import type { Runtime } from './runtime.ts';

const css = readFileSync(new URL('./static/preview.css', import.meta.url), 'utf8');

/** Everything under /preview: the tour, outbox, scenarios and controls. */
export function previewRoutes(_rt: Runtime): Hono {
  const routes = new Hono();
  routes.get('/static/preview.css', (c) => c.body(css, 200, { 'Content-Type': 'text/css; charset=utf-8' }));
  return routes;
}
