import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { Runtime } from '../../preview/runtime.ts';
import { seed } from '../../preview/seed.ts';
import { trialQueries } from '../support/trial-metrics.ts';
import { PREVIEW_BASE_URL, testRuntime } from './support.ts';

let rt: Runtime;
beforeAll(async () => {
  rt = await testRuntime(seed);
}, 300_000);
afterAll(async () => {
  await rt?.stop();
});

const page = async (path: string) => {
  const res = await rt.fetch(new Request(`${PREVIEW_BASE_URL}${path}`));
  expect(res.status).toBe(200);
  return res.text();
};

test("the tour links every seeded plan's public and manage page, and its emails", async () => {
  const tour = await page('/preview');
  for (const plan of rt.seeded) {
    expect(tour).toContain(`href="/p/${plan.publicToken}"`);
    expect(tour).toContain(`href="/m/${plan.manageToken}"`);
    expect(tour).toContain(`href="/preview/outbox?plan=${plan.planId}"`);
  }
});

test('the tour covers each part of the app and links the scenarios', async () => {
  const tour = await page('/preview');
  for (const heading of ['Publish', 'Commit', 'Emails', 'Reminders', 'Check-in', 'Call-off', 'Trial metrics']) {
    expect(tour).toContain(`<h2>${heading}</h2>`);
  }
  expect(tour).toContain('href="/preview/scenarios"');
  expect(tour).toContain('href="/p/not-a-token"');
});

test('the tour lists what fakes cannot show, including the wall-clock now() limit', async () => {
  const tour = await page('/preview');
  expect(tour).toContain('Not shown on fakes');
  expect(tour).toContain('Postgres <code>now()</code>');
});

test('the outbox shows subject, recipient, time and a clickable manage link', async () => {
  const outbox = await page('/preview/outbox');
  const manageLink = rt.outbox.entries().find((e) => e.kind === 'manage_link')!;
  expect(outbox).toContain(manageLink.subject.replaceAll("'", '&#39;'));
  expect(outbox).toContain('ana@example.test');
  expect(outbox).toMatch(new RegExp(`<a href="${PREVIEW_BASE_URL}/m/[A-Za-z0-9_-]+">`));
});

test('the outbox filters by plan and marks a rejected email', async () => {
  const plan = rt.seeded.find((p) => p.key === 'rejected-email')!;
  const other = rt.seeded.find((p) => p.key === 'open-alone')!;
  const outbox = await page(`/preview/outbox?plan=${plan.planId}`);
  expect(outbox).toContain(plan.venue);
  expect(outbox).not.toContain(other.venue);
  expect(outbox).toContain('class="status-rejected"');
});

test('metrics shows one table per trial query and no error', async () => {
  const metrics = await page('/preview/metrics');
  expect(metrics.match(/<table/g)?.length).toBe(trialQueries().length);
  expect(metrics).not.toContain('class="status-failed"');
});

test('a mail card sets its own text colour with its light background, so it reads in dark mode too', () => {
  const css = readFileSync('preview/static/preview.css', 'utf8');
  const rule = css.slice(css.indexOf('.mail {'), css.indexOf('}', css.indexOf('.mail {')));
  expect(rule).toContain('background: #fff');
  expect(rule).toMatch(/\bcolor: #1/);
});
