# calvin preview: a hand-run mini release (design)

> Superseded in part by `2026-12-11-calvin-preview-working-app-design.md`. The tour, seed, scenarios and metrics described here were removed; the runtime, the clock and the guardrails still stand.

Status: draft for the orchestrator's approval (speaking for the operator), 2026-12-11.

## Intent

Five epics of calvin are merged, and the operator has never clicked through it. They want **working software to try**: the real screens, and the behaviour that has no screen (confirmations, reminders, check-in, call-off), not a report about it. This is the first hand-run of lf-factory idea 16, step A ("Releases you can see", lf-factory #165). What we learn here tells the factory what its Release step must do later.

Success: the operator opens one link on their phone and, from a short tour, reaches every screen in every state Epics 1–5 built. They can read every email as received. They can run a plan's whole life in about a minute with inputs they pick, and see what happened on a timeline. It costs nothing to run, and no real account is touched.

## Goals

1. `preview/` runs the **real app** (`createApp` from `src/web/app.ts`, the real workflow and activities) on **fakes only**: the test suite's `fakeEmail()` and `fakeSuggest()` from `tests/support/fakes.ts`, the canned suggestion in `tests/fixtures/anthropic/good.json`, an embedded Postgres, and Temporal's in-process time-skipping test server (`TestWorkflowEnvironment.createTimeSkipping()`, the same as `tests/workflow/plan-workflow.test.ts`).
2. A preview-only **outbox** page shows every email "sent", rendered the way a phone mail app shows it.
3. **Seed data** reaches every state built in Epics 1–5 (list below).
4. **Scenarios** for behaviour with no screen. Each runs with inputs the operator picks and shows a timeline of what happened.
5. A **start page** ("what's new"), which tours the whole app at phone width and links straight into each seeded screen.
6. **Clean by structure**, per #165: fakes stay in `tests/`; preview wiring stays in `preview/`; each folder has a `CLAUDE.md`; a guardrail test fails CI if `src/` imports from `tests/` or `preview/`; the Dockerfile never copies `preview/`; nothing generated is committed; `CODING_STANDARDS.md` carries the rule.

## Non-goals

- No change to production, Railway, `.railway/`, the deploy runbook or the `production` branch.
- No new fakes. The preview may wrap a test fake (for example, to stamp each send with preview time), but it doesn't reimplement one.
- No behaviour change in `src/`. If the preview finds a bug, it's reported, not fixed here.
- No recordings or screenshots in the repo. Those go on the `preview-calvin-6` GitHub Release later, which the orchestrator makes.
- No hosting beyond this machine on the LAN.
- No offline guarantee on the first start. `createTimeSkipping()` downloads Temporal's test-server binary once, with no account or key, as CI already does for the workflow tests. After that it runs from the cache.

## Anti-goals (a failure even if it runs)

- Anything in the preview that can reach a real service: Resend, Anthropic, Temporal Cloud, or a Temporal server on `localhost:7233`.
- Preview or fake code reachable from `src/`, or copied into the image.
- A tour that's a report: text about the app instead of links into it.
- States that drift wrong while the operator browses, with no way back to a clean start.

## Constraints

- No credentials: the launcher reads no `.env` and needs no secret. It refuses to start if a Temporal address it would use is `localhost:7233`/`127.0.0.1:7233`. (The test server picks its own free port.)
- Node 26 with native TypeScript stripping, as `src/` uses. The launcher is `node preview/main.ts` (npm script `preview`).
- The preview's dependencies (`@temporalio/testing`, `embedded-postgres`) are devDependencies. That's a second fence: they aren't installed in the image (`npm ci --omit=dev`).
- Phone first: every preview page works at 360px, and the app pages are already built that way.

## Approaches considered

- **A. In-process launcher on the test fakes, with a time-skipping clock (chosen).** One Node process runs embedded Postgres, the Temporal test server, a worker on the real workflow and activities, and the real Hono app, with preview routes mounted beside it. The browsing clock runs at wall speed and jumps when the operator presses "skip". Each scenario run gets its own fresh time-skipping environment, so its skips don't move the seeded plans. This is what the brief asks for, and it exercises the real code paths.
- **B. `temporal server start-dev` on another port, in real time.** Rejected: the brief asks for the test server on a skipped clock. In real time, "a plan's whole life in a minute" would need schedules shorter than the plan rules allow.
- **C. Static pages rendered from the views with fixture data** (like the earlier mockup sheets). Rejected: it isn't working software. Nothing commits, sends or times out.
- **D. One Temporal environment shared by browsing and scenarios.** Rejected: a scenario's time skip (or awaiting its result, which unlocks skipping) would fire every seeded plan's timers too.

## Design

### Launcher: `preview/main.ts`

1. Start embedded Postgres in `.factory/preview-pgdata`, wiped on every start (`.factory/` is git-ignored and docker-ignored), on `PREVIEW_PG_PORT` (default 5436). Run the real migrations (`src/db/migrate.ts`).
2. Start `TestWorkflowEnvironment.createTimeSkipping()`. Check its address isn't port 7233.
3. Create the fakes:
   - `fakeEmail()`, wrapped by `preview/outbox.ts`, which stamps each attempt with preview time and its outcome (sent, failed and retried, rejected);
   - `fakeSuggest(<good.json>)`;
   - `planWorkflows` = the real `createPlanWorkflows(env.client)`.
4. Run a `Worker` on `env.nativeConnection` with the real `workflows.ts` and `createActivities({ db, sendEmail, baseUrl })`.
5. Serve one Hono app:
   - preview routes under `/preview/*`;
   - everything else to the real `createApp(deps, { baseUrl })`.

   `BASE_URL` comes from `PREVIEW_BASE_URL` (default `http://localhost:8090`), so email links and CSRF work on the LAN address. The server listens on `PREVIEW_HOST` (default `127.0.0.1`; `0.0.0.0` for the LAN) and `PREVIEW_PORT` (default 8090).
6. Run the seed, then print the start page URL.

**The clock** (`preview/clock.ts`): `now()` = wall time + offset. "Skip" calls `env.sleep(ms)` (which fires due timers and runs their activities), then sets the offset from `env.currentTimeMs()`. That keeps the app's `deps.now` and Temporal's clock the same. Controls:
- +1 hour;
- +1 day;
- "to the next event", the earliest upcoming deadline, reminder or check-in among open and confirmed plans, read from the database;
- **Reset**, which re-seeds a fresh preview (new database contents, new environment).

**Switches** (preview-only, reusing the fakes' own controls):
- the next suggestion fails (`fakeSuggest.failWith`), which shows the fallback card;
- the next email to an address fails once (`failNextTo`);
- every email to an address is rejected (`rejectTo`).

**A preview bar** on every page, the app's included: preview time, Skip, Outbox (count), Tour, Scenarios. It's injected by preview middleware into HTML responses. It's styled from a preview stylesheet served under `/preview/`, and needs no inline script or style, so the app's CSP stays as it is. (If the CSP blocks the stylesheet, the bar goes on preview pages only and app pages get a plain text link back. That's the builder's call, recorded in the plan.)

### Outbox: `/preview/outbox`

- **Order and filters:** newest first. Filter by recipient and by plan.
- **Each email:** from (the preview's `EMAIL_FROM` placeholder), to, subject, preview time, and the body text with its links made clickable. The links go to the preview's own base URL, so "open your manage page" works.
- **Look:** a phone mail view.
- **Failures:** failed and rejected attempts show as such, beside the sends that went through.

### Seed: `preview/seed.ts`

Plans are created through the real domain functions (`publish`, `commit`, `withdraw`, `callOff`) and the real routes where a route is the only way in (the check-in answer). The clock is then skipped so each plan reaches its state through its real workflow. Seeding runs in time order:
- First, at the starting time, publish every plan, with schedules relative to the seed's final time, and add the commits and withdrawals.
- Then skip to the final time.
- Then do the actions that must come late: check-in answers, and call-offs after confirmation.

Seeded states, each a named plan (venues say what they show) with links to every page it has:

| Epic | State |
|---|---|
| 1 | Create page:<br>• inputs (empty);<br>• validation errors;<br>• suggestion card (canned);<br>• fallback when the suggestion fails (via the switch);<br>• the "again" form from an old plan (3.6);<br>• rate-limited (reached by publishing four times in an hour; the tour says how).<br>Published page with the share text. |
| 2 | Public page:<br>• open, creator only (needs more, 1 of 3);<br>• one short (2 of 3);<br>• confirmed ("It's on");<br>• a committer withdrawn and able to come back;<br>• a commit refused as closed.<br>Withdraw page in each state (open, confirmed, called off, already withdrawn). |
| 3 | Called off at the deadline for missing the minimum ("Not this time").<br>Confirmation emails.<br>24h reminder sent.<br>Morning reminder sent.<br>Manage page in every display state (`needs_more`, `on`, `happening_now`, `was_on`, `not_this_time`).<br>The call-off confirm, and the "too late" notice.<br>A creator's call-off before and after confirmation.<br>"Start a new plan from this one". |
| 4 | Check-in email sent and unanswered.<br>Answered "it happened" (and attendance).<br>Answered "it didn't happen".<br>One committer's email rejected while the others still go out (4.2). |
| 5 | The shared styles and end pages:<br>• not-found;<br>• system error;<br>• withdraw with a way back;<br>• the creator's call-off message in their own words;<br>• check-in pages that name the plan. |

The builder confirms this list against `specs/calvin-2..6/epics.md` and the views. Any state that can't be reached on fakes is listed on the start page under "Not shown", with the reason.

### Scenarios: `preview/scenarios/`

**Shape.** Each scenario is a module with:
- an id and a title;
- a one-line description;
- its inputs (a zod schema with defaults, rendered as a form);
- `run(ctx, inputs)`.

**Running.** The runner gives every run a fresh time-skipping environment with its own worker and a wrapped `fakeEmail()`. It also gets its own database: a second database, `calvin_scenarios`, in the same embedded Postgres, migrated at launch and emptied before each run. It then drives the plan through domain calls and `env.sleep`, and awaits the workflow's result. Runs go one at a time.

So a scenario never touches what the operator is browsing: its plans aren't in the browsing database, its clock isn't the browsing clock, and "to the next event" never sees it (builder's call, after the builder check).

**The timeline.** It merges, in preview time and relative to publish ("T+1d 02:00"):
- the workflow history (timers started and fired, activities scheduled, failed with their attempt number, completed; signals received; workflow completed);
- the plan's `events` rows (state changes, commits, emails);
- the email attempts.

**The pages at the end.** A run also renders its plan's public and manage pages at the end. It does this through a `createApp` bound to the run's database and clock, using `app.request()`, and keeps the HTML in memory. The run page shows these pages read-only, in a sandboxed frame, so they show the outcome but their buttons don't act. A scenario plan has no live workflow once its run ends, which is why the pages aren't live (builder's call).

**Placing events.** Event rows are stamped with Postgres `now()` (wall time), so they can't be placed by `createdAt`. Each activity is wrapped in the scenario worker: when it finishes, the new `events` rows (by id) get the activity's scheduled time in Temporal's clock. Rows written by the runner's own domain calls get the run's clock at the call. The timeline then sorts everything by that preview time, with ties broken by id (builder's call).

Scenarios, each with inputs the operator can change:

1. **A plan's whole life in one minute.** Inputs: minimum, number of committers, days until the gathering, the deadline, and the check-in answer. It runs publish, commits, confirmed, "It's on", the 24h and morning reminders, check-in, then the answer.
2. **It misses its minimum.** Inputs: minimum and committers. Called off at the deadline, then "Not this time".
3. **The creator calls it off.** Inputs: when (before the deadline, after confirmation, between the reminders). Shows "Not this time" to everyone but the creator, and that no later email goes out.
4. **A late committer.** Inputs: when they commit after confirmation. Shows they get "It's on", then each reminder, in order.
5. **A send fails.** Inputs: one address fails once (retried and sent late), or one is rejected (skipped, the others still sent).
6. **A lost call-off signal.** The plan is called off in the database, but no signal arrives. Shows the workflow reads the database and still sends "Not this time" (4.4).
7. **Short notice.** Input: hours until the gathering. Shows the 24h reminder skipped, or the morning one dropped by the 6-hour rule (FR021).

### Trial metrics: `/preview/metrics`

Story 4.7 has no screen: the operator measures trials by running the SQL in the database schema doc's "Trial metric queries". This page runs those same statements, read through `tests/support/trial-metrics.ts`'s `trialQueries()`, against the browsing database, and shows each result as a table. So the operator sees what the queries return over the seeded plans (builder's call, after the builder check).

### Start page: `/preview`

The "what's new" tour, written for a first look. It has six short sections:
- publish;
- commit;
- emails;
- reminders;
- check-in;
- call-off.

A seventh, short section links the trial metrics. Each section has a sentence or two on what the operator will see, links straight to the seeded screens and the outbox filtered to that plan, and a "run it" link to the matching scenario. It ends with a "Not shown on fakes" list. It's one column, phone first, styled with the app's `public/app.css` (through `src/web/views/layout.ts`) plus the preview stylesheet.

### Keeping it clean

- `tests/CLAUDE.md`: the test suite and its fakes; the fakes are reused by `preview/`; never imported by `src/`; never shipped.
- `preview/CLAUDE.md`: runs the app on fakes, for the operator to try; never deployed and never imported by `src/`; extend it each release, with no per-epic folders.
- A guardrail test (`tests/guardrails-layout.test.ts`) checks:
  - that no file under `src/` has an import or dynamic import resolving into `tests/` or `preview/`;
  - that the Dockerfile has no `COPY` of `tests` or `preview`, and copies nothing else broader than today's paths;
  - that `.dockerignore` lists `preview` and `tests`.
- `tsconfig.json` includes `preview`, so `tsc --noEmit` type-checks it in CI.
- Preview tests live in `tests/preview/`.
- `CODING_STANDARDS.md` gets the rule; the root `CLAUDE.md` gets a pointer to `preview/`.
- Nothing generated: the database is under `.factory/`, and the outbox and scenario runs live in memory.

### Tests (TDD, in `tests/preview/`)

- **Clock:** skipping moves `now()` and the Temporal clock together.
- **Outbox:** the wrapper records sent, failed and rejected attempts with preview time, and the page renders them.
- **Seed:** after seeding, each named plan is in its intended state (the public and manage display states, the emails sent so far, the check-in answers).
- **Scenarios:** the whole-life scenario's timeline holds the expected entries in order. The failure scenarios show the retry and the skip.
- **Routes:** the start page links to every seeded plan. The preview bar is on app pages. Reset gives a fresh seed.
- **Guardrails:** each one fails on a planted violation in a temp copy (the pattern the existing guardrail tests use), and passes on the repo.

## After merge (not in the PR)

- **Serving:** the builder serves it from this machine:

  ```
  PREVIEW_HOST=0.0.0.0 PREVIEW_BASE_URL=http://<lan-ip>:8090 npm run preview
  ```

  It needs one firewall rule for the operator to approve:

  ```
  sudo ufw allow from 192.168.86.0/24 to any port 8090 proto tcp
  ```
- **Tagging:** the orchestrator tags `preview-calvin-6` and writes the GitHub Release.

## Known limits ("Not shown on fakes")

- **Suggestions:** one canned suggestion, so "suggest another" returns the same card. Real Sonnet suggestions, their latency and their web search aren't shown.
- **Email:** delivery and the look in real mail clients (Gmail, iOS Mail) aren't shown. The outbox shows the text calvin sends.
- **Temporal:** Temporal Cloud, deploys and worker versioning aren't shown.
- **Rate limits:** they key on the socket address here, not Railway's `X-Real-IP`.
- **Database timestamps:** a few writes stamp time with Postgres `now()`, not the app's clock: a deadline call-off's `calledOffAt`, a check-in's `answeredAt`, and event `createdAt`. They read wall time in the preview. The timeline uses preview time from Temporal and the outbox instead. This is reported as a finding, not fixed here.

## Left to the builder

- File and function names inside `preview/`.
- The preview bar's markup.
- Exact wording on the tour.
- How the timeline is laid out.
- The order of the seed steps.
