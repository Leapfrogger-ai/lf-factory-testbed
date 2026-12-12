// calvin's forms submitted by a real browser. Request-level tests set Origin by hand, so they can't see what a browser
// actually sends; this one can. It serves calvin over plain http on a name that isn't localhost, where a browser sends
// no Sec-Fetch-Site and calvin's csrf check has only the Origin header to go on: the strictest case.
import { existsSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { serve, type ServerType } from '@hono/node-server';
import { chromium, type Browser, type Page } from 'playwright-core';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { nextEvent } from '../../preview/next-event.ts';
import { startRuntime, type Runtime } from '../../preview/runtime.ts';
import { resetDb, testDb } from '../support/db.ts';

const HOST = 'calvin.test';

function browserPath(): string {
  const candidates = [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
  const found = candidates.find((path) => path && existsSync(path));
  if (!found) throw new Error('no Chrome or Chromium found: set CHROME_PATH');
  return found;
}

let rt: Runtime;
let server: ServerType;
let browser: Browser;
let base: string;

beforeAll(async () => {
  await resetDb(testDb().db);
  let handler: Runtime['fetch'] = async () => new Response('starting', { status: 503 });
  const port = await new Promise<number>((resolve) => {
    server = serve({ fetch: (req, env) => handler(req, env), hostname: '127.0.0.1', port: 0 }, (info: AddressInfo) =>
      resolve(info.port),
    );
  });
  base = `http://${HOST}:${port}`;
  rt = await startRuntime({ databaseUrl: process.env.TEST_DATABASE_URL!, baseUrl: base });
  handler = rt.fetch;
  browser = await chromium.launch({ executablePath: browserPath(), args: [`--host-resolver-rules=MAP ${HOST} 127.0.0.1`] });
}, 180_000);

afterAll(async () => {
  await browser?.close();
  server?.close();
  await rt?.stop();
});

/** Clicks a submit button and returns the status of the POST it sent. */
async function submit(page: Page, button: string): Promise<number> {
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.request().method() === 'POST'),
    page.getByRole('button', { name: button, exact: true }).click(),
  ]);
  await page.waitForLoadState();
  return response.status();
}

function linkIn(to: string, pattern: RegExp): string | undefined {
  for (const entry of rt.outbox.entriesTo(to).toReversed()) {
    const match = entry.text.match(pattern);
    if (match) return match[0];
  }
  return undefined;
}

async function suggestAndPublish(page: Page, name: string, email: string): Promise<{ publicLink: string; manage: string }> {
  await page.goto(`${base}/`);
  await page.getByLabel('City').selectOption({ label: 'Oakland' });
  await page.getByLabel('Rough area').fill('Rockridge');
  await page.getByLabel('Rough time').fill('Saturday morning');
  expect(await submit(page, 'Suggest a plan'), 'suggest').toBe(303);
  await expect.poll(() => page.getByRole('button', { name: 'Publish plan' }).count()).toBe(1);

  await page.getByLabel('Your name').fill(name);
  await page.getByLabel('Your email').fill(email);
  expect(await submit(page, 'Publish plan'), 'publish').toBeLessThan(400);
  await page.getByText('Your plan is ready to share').waitFor();
  return { publicLink: await page.getByLabel('Link to share').inputValue(), manage: new URL(page.url()).pathname.replace(/\/published$/, '') };
}

async function commit(page: Page, publicLink: string, name: string, email: string): Promise<void> {
  await page.goto(publicLink);
  await page.getByLabel('Your name').fill(name);
  await page.getByLabel('Email').fill(email);
  expect(await submit(page, "I'm in"), `commit ${name}`).toBeLessThan(400);
  await page.getByText(`You're in, ${name}`).waitFor();
}

test('every form in calvin works from a real browser: suggest, publish, commit, withdraw, check-in, call off', async () => {
  const page = await browser.newPage();

  const plan = await suggestAndPublish(page, 'Ana', 'ana@example.com');
  for (const [name, email] of [['Mia', 'mia@example.com'], ['Raj', 'raj@example.com'], ['Sam', 'sam@example.com']] as const) {
    await commit(page, plan.publicLink, name, email);
  }

  const withdrawLink = linkIn('sam@example.com', /http:\/\/\S+\/w\/\S+/);
  expect(withdrawLink, "Sam's withdraw link").toBeDefined();
  await page.goto(withdrawLink!);
  expect(await submit(page, 'Withdraw'), 'withdraw').toBe(303);
  expect(page.url()).toContain('done=1');

  // Move time past the plan, one deadline or reminder at a time, until the check-in email arrives.
  let checkIn: string | undefined;
  for (let i = 0; i < 6 && !checkIn; i++) {
    const next = await nextEvent(rt.db, rt.clock.now());
    if (!next) break;
    await rt.clock.skipUntil(next.at.add({ seconds: 1 }));
    await expect.poll(async () => (await nextEvent(rt.db, rt.clock.now()))?.at.epochMilliseconds ?? 0, { timeout: 10_000 }).not.toBe(next.at.epochMilliseconds);
    checkIn = linkIn('ana@example.com', /http:\/\/\S+\/c\/\S+\/yes/);
  }
  expect(checkIn, "Ana's check-in link").toBeDefined();
  await page.goto(checkIn!);
  expect(await submit(page, 'Yes'), 'check-in').toBe(200);
  await page.getByText('Thanks').first().waitFor();

  const second = await suggestAndPublish(page, 'Lee', 'lee@example.com');
  await page.goto(`${base}${second.manage}`);
  await page.locator('summary', { hasText: 'Call it off' }).click();
  expect(await submit(page, 'Call it off'), 'call off').toBe(303);
  expect(page.url()).toContain('notice=called-off');
  await page.getByText('Called off.').waitFor();

  await page.close();
}, 120_000);
