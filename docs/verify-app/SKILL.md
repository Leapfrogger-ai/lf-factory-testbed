---
name: verify-app
description: How to start calvin on fakes, act as a user, and record proof for each acceptance criterion. Read by the verify session.
app_hosts: [calvin.test]
---

# Verify calvin

The verify box only ever holds fakes and seed or sample data, never real personal data. calvin's preview uses only the fakes in `tests/support/fakes.ts` (a fake mailer whose outbox you can read, fake plan suggestions) and an empty throwaway database that it creates on every start.

## How to start and stop the app

The box has no internet: nothing here may download. The toolchain and every run-time download are already in the read-only cache, put there by the project's `setup` (`sh scripts/verify-box/setup.sh`, see `specs/calvin-6/test-strategy.md`): Node 26.15.0, npm's cache and Temporal's time-skipping test server. The harness runs Temporal's test server from a copy in a writable temp folder, because the cache is read-only. npm's cache is in the shared cache.

- **Start:** `sh scripts/verify-box/proof.sh .factory/proof/<script>`. Base URL `http://calvin.test:8090`, host name `calvin.test`. The command starts a fresh calvin preview (`preview/main.ts`, listening on `127.0.0.1:8090`, with `PREVIEW_BASE_URL=http://calvin.test:8090`), waits until `/healthz` answers (up to 180 s), then runs `node .factory/proof/<script>` with `BASE_URL=http://calvin.test:8090` set. Every run starts from an empty database, so each script makes the state it needs itself, as a user would. Run one script at a time: the preview always takes ports 8090 and 5436.
- **Proof scripts** are Node ES modules (`.ts` runs as is on Node 26, or `.mjs`) that import `chromium` from `playwright-core`, which is installed. calvin's forms only accept posts from the base URL, so always open pages under `http://calvin.test:8090`, never `localhost` or `127.0.0.1`.
- **Host names:** `app_hosts` in the frontmatter lists every host name the app is reached at, starting with the base URL's host. The verify box points each one at the app; nothing else resolves. Host names only (letters, digits, dots, hyphens), never an Anthropic host.
- **Browser:** Chromium from `CHROME_PATH`, launched with `--no-proxy-server`. Also pass `--host-resolver-rules=MAP calvin.test 127.0.0.1`, so the same script works outside the box:

  ```ts
  import { chromium } from 'playwright-core';
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH,
    args: ['--no-proxy-server', '--host-resolver-rules=MAP calvin.test 127.0.0.1'],
  });
  const page = await browser.newPage();
  await page.goto(`${process.env.BASE_URL}/`);
  ```

- **Clock:** time in the preview only moves when you skip ahead, on the preview's own page, `http://calvin.test:8090/preview` (the "Inbox · N" link in the corner of every calvin page). Its "Preview time" card shows the current preview time and has three buttons, which post to `/preview/clock`: **Skip to the next thing** (to one second past the next deadline, reminder or check-in, named under the button; shown only when one is ahead), **+1 hour** and **+1 day**. Each skip fires every Temporal timer that falls due on the way, so the emails they send are in the outbox when the page reloads. Press them in the browser, like a user. Time never goes back; a fresh start begins at the wall-clock time.
- **Stop:** the `proof` command stops the app itself when the script exits, whatever its status: SIGTERM to the app's whole process group (the preview, its Postgres and Temporal's test server), SIGKILL to what is left after 10 more seconds, or after 30 s in all. It then exits with the script's status. Close the browser at the end of the script. The app's own output is written beside the script, as `.factory/proof/<script name without extension>.server.log`; its last lines at the stop (a Postgres "terminating connection due to administrator command" error from the preview's shutdown) are the stop, not a failure. Run with no argument, `sh scripts/verify-box/proof.sh` starts the app in the foreground until SIGTERM or Ctrl-C; the verify session never needs that.

## How to act as a user

Only what a user could do: calvin's pages and forms in Chromium, the fake mailer's outbox at `/preview` (one inbox per address, `/preview/inbox?to=<address>`, whose links open the real pages), and the clock buttons on `/preview`. Every email calvin "sends" lands in that outbox; follow its links as the recipient would. Never internal setters: no direct database writes or service calls to fake a state the user couldn't reach, and no requests to Temporal.

## Feature map

| Area | Reached by | Proof kind |
|------|-----------|-----------|
| Suggest a plan | `/`: choose City, fill Rough area and Rough time, press **Suggest a plan**; the card that comes back can be changed (**Change**) or re-suggested | `browser run` |
| Publish a plan | On the suggestion card, fill Your name and Your email, press **Publish plan**; lands on `/m/<token>/published`, "Your plan is ready to share", with the Link to share and **Manage your plan**. The creator's manage-link email is in the outbox | `browser run`, `email followed` |
| Join a plan ("I'm in") | Open the Link to share (`/p/<token>`), fill Your name and Email, press **I'm in**; "You're in, <name>". Joiners get emails with their withdraw link | `browser run`, `email followed` |
| Withdraw | The withdraw link in a joiner's email (`/w/<token>`), press **Withdraw** (or **Stay in**); "You're out" | `email followed` |
| Manage and call off | The manage link (from the published page or the creator's email), `/m/<token>`: open **Call it off**, press **Call it off** (or **Keep it**); "Called off." Everyone in gets a "Called off" email | `browser run`, `email followed` |
| Start a new plan from an old one | **Start a new plan from this** on the manage page, `/m/<token>/new` | `browser run` |
| Deadline, confirmation and reminders | Skip ahead on `/preview` past the plan's deadline, then to the day-before and morning reminders; read the "It's on", "Not this time", "Tomorrow" and "Today" emails in the outbox | `email followed` |
| Check-in ("Did it happen?") | Skip ahead past the plan; the creator's check-in email has Yes and No links (`/c/<token>/<question>/<yes or no>`); open one and press its button; "Thanks" | `email followed` |
| Not found and error pages | A bad or unknown token under `/p/`, `/m/`, `/w/` or `/c/`: "Plan not found" | `browser run` |
| The preview's inbox and clock | `/preview` and `/preview/inbox?to=<address>`; not part of calvin itself, only how a proof reads email and moves time | `test only` |
| Health check | `GET /healthz` answers `ok` | `test only` |

A story that adds or changes a user-facing area also updates this map.

## What to record per criterion

All of it under `.factory/proof/`, named after the criterion (for example `ac1-publish.ts`, `ac1-publish.aria.txt`, `ac1-publish.png`):

- the proof script
- an accessibility snapshot (`ariaSnapshot`), e.g. `await page.locator('body').ariaSnapshot()` written to a `.aria.txt` file
- a screenshot (`page.screenshot({ path, fullPage: true })`)
- the relevant server log lines: the `proof` command writes the app's output to `<script name>.server.log`; quote the lines that matter in `observed`
- for anything that changes data, a second, read-only view that shows the change took (for example the plan page after "I'm in", the manage page after a call-off, or the recipient's inbox page after an email)
