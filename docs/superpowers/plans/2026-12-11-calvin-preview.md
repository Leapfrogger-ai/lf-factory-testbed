# calvin preview Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `npm run preview` runs the real calvin app on the test suite's fakes. It includes a skippable clock, an outbox, seeded plans in every Epic 1–5 state, scenarios with timelines, a trial-metrics page and a phone-width tour. It's fenced off from `src/` and from the image.

**Architecture:** `preview/runtime.ts` builds everything from injected database URLs:
- a time-skipping `TestWorkflowEnvironment`;
- a worker on the real `workflows.ts` and `createActivities`;
- the real `createApp` with the preview's fakes;
- the preview routes, mounted in front of the app.

`preview/main.ts` only adds embedded Postgres and `serve()`. The seed drives the real HTTP routes through `app.request()` and skips the clock. Scenarios each get a fresh environment and a separate database.

**Tech Stack:** Node 26 (native TS stripping), Hono, Drizzle/pg, `@temporalio/testing` 1.24.0, `embedded-postgres`, Vitest, zod.

**Spec:** `docs/superpowers/specs/2026-12-11-calvin-preview-design.md`

## Global Constraints

- **No real services.** Nothing reads `.env` or any secret. No Resend, Anthropic or Temporal Cloud. Never connect to a Temporal address on port 7233: the runtime throws `refusing Temporal on port 7233` if the environment's address ends in `:7233`.
- **Fakes only from `tests/support/fakes.ts`** (`fakeEmail`, `fakeSuggest`), plus the canned suggestion `tests/fixtures/anthropic/good.json`. Wrapping a fake is allowed. A new fake isn't.
- **`src/` doesn't change.** Findings are reported, not fixed.
- **Don't touch** `.railway/`, `docs/deploy-runbook.md` or `production`.
- **Defaults:** `PREVIEW_HOST` `127.0.0.1`, `PREVIEW_PORT` `8090`, `PREVIEW_BASE_URL` `http://localhost:8090`, `PREVIEW_PG_PORT` `5436`, data dir `.factory/preview-pgdata` (wiped on start), databases `calvin_preview` and `calvin_scenarios`.
- **Nothing generated is committed.**
- **Preview tests** live in `tests/preview/`. `tsconfig.json` includes `preview`.
- **Every preview page** works at 360px width with no horizontal scroll.
- Plan times are local to `America/Los_Angeles` (`src/domain/time.ts`).

## Review Focus

1. **A phone opens the preview by a host other than `PREVIEW_BASE_URL`.** Every POST gets hono/csrf's 403. The launcher prints the exact URL to open. The tour says "open it from this address", and the 403 page is the app's. Test: a POST with a mismatched `Origin` is 403, and the printed start URL equals `${baseUrl}/preview` (Task 4).
2. **The operator publishes a fourth plan within an hour.** They get the app's rate-limited page. The tour says "+1 hour" resets it. Test: after the seed, four publishes from one IP give the limited page, and after `skip(1h)` a fifth succeeds (Task 6).
3. **Reset while plans have pending timers.** Reset gives a fresh seed with no workflows left from the old environment firing into the new database. Test: after reset, the outbox is only the new seed's, and the plan count equals the seed size (Task 5).
4. **A scenario's inputs are out of range** (minimum 0, committers 50, gathering in the past). The form re-renders with the zod message, and nothing runs. Test: posting a bad input re-renders 422 with the message (Task 8).
5. **An email is rejected for a committer.** The outbox shows it as rejected, and the others for that plan as sent. Test: in the seeded "rejected address" plan (Task 6).

---

### Task 1: Layout guardrails, folder notes and the rule

**Files:**
- Create: `tests/guardrails-layout.test.ts`, `tests/CLAUDE.md`, `preview/CLAUDE.md`
- Modify: `.dockerignore` (add `preview`), `tsconfig.json` (`"include": ["src", "tests", "preview", "*.ts"]`), `CODING_STANDARDS.md` (Structure: a new rule), `CLAUDE.md` (a pointer to `preview/`), `package.json` (script `"preview": "node preview/main.ts"`)

**Interfaces:** Produces `importsIntoForbiddenDirs(files: { file: string; text: string }[]): string[]`, exported from the test file's helper `tests/support/layout.ts`. It returns `"<file>: <specifier>"` for every static `import … from`, `export … from` or `import()` specifier in a file under `src/` whose relative path resolves under `tests/` or `preview/`.

- [ ] **Step 1: Write the failing tests** in `tests/guardrails-layout.test.ts`:
  - `src/ never imports tests/ or preview/`: `expect(importsIntoForbiddenDirs(srcFiles)).toEqual([])`.
  - `the check catches a planted import`: `importsIntoForbiddenDirs([{ file: 'src/web/x.ts', text: "import { a } from '../../tests/support/fakes.ts'" }, { file: 'src/y.ts', text: "await import('../preview/seed.ts')" }])` equals `['src/web/x.ts: ../../tests/support/fakes.ts', 'src/y.ts: ../preview/seed.ts']`.
  - `the image copies only drizzle, public and src`: every `COPY` source in `Dockerfile` is in `['package.json', 'package-lock.json', 'drizzle', 'public', 'src']`.
  - `.dockerignore keeps tests and preview out`: its lines include `tests` and `preview`.
  - `tests/ and preview/ say what they are`: both `CLAUDE.md` files exist, and each contains `never imported by src/` and `never shipped` / `never deployed`.
- [ ] **Step 2: Run** `npx vitest run tests/guardrails-layout.test.ts`. Expected: FAIL (the helper is missing; then preview missing from `.dockerignore`; then the `CLAUDE.md` files missing).
- [ ] **Step 3: Implement** the helper (a regex over specifiers, resolved with `path.posix`). Add the two `CLAUDE.md` files (three or four lines each: what it is, who uses it, never imported by `src/`, never shipped or deployed). Make the config edits. The `CODING_STANDARDS.md` rule: "Fakes live only in `tests/` and preview wiring only in `preview/`; `src/` never imports either, the image never copies them, and nothing a preview generates is committed — test and preview code can't reach users, and there's nothing to clean up later (lf-factory idea 16)."
- [ ] **Step 4: Run** `npx vitest run tests/guardrails-layout.test.ts && npx tsc --noEmit`. Expected: PASS, and tsc clean.
- [ ] **Step 5: Commit** with the message "Fence tests/ and preview/ off from src/ and the image".

### Task 2: The preview clock

**Files:** Create `preview/clock.ts`. Test: `tests/preview/clock.test.ts`.

**Interfaces:** Produces:
- `type TimeSource = { currentTimeMs(): Promise<number>; sleep(ms: number): Promise<void> }`;
- `createClock(source: TimeSource): Promise<PreviewClock>`;
- `type PreviewClock = { now(): Temporal.Instant; skip(ms: number): Promise<void>; sync(): Promise<void> }`.

`now()` is the wall time plus an offset. `sync()` sets the offset from `source.currentTimeMs()`. `skip` is `sleep`, then `sync`. Skips run one at a time (a promise chain).

- [ ] **Step 1: Write the failing tests** with a fake `TimeSource` whose time is a variable:
  - `now() starts at the source's time` (within 50 ms);
  - `skip(3_600_000) moves now() by an hour and calls sleep once with 3_600_000`;
  - `two skips at once run one after the other` (the sleep calls don't overlap).
- [ ] **Step 2: Run** `npx vitest run tests/preview/clock.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `preview/clock.ts`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** with the message "Preview clock: app time follows the Temporal test server".

### Task 3: The outbox recorder

**Files:** Create `preview/outbox.ts`. Test: `tests/preview/outbox.test.ts`.

**Interfaces:** Consumes `fakeEmail()` from `tests/support/fakes.ts`, `EmailPayload` and `SendEmail`. Produces:
- `type OutboxEntry = { n: number; at: Temporal.Instant; to: string; subject: string; text: string; kind: string; planId: string; status: 'sent' | 'failed' | 'rejected' }`;
- `createOutbox(fake: ReturnType<typeof fakeEmail>, now: () => Temporal.Instant): { send: SendEmail; entries(): OutboxEntry[]; clear(): void }`.

`kind` comes from the `kind` tag, and `planId` from the idempotency key's middle segment (`<kind>/<planId>/<commitId>`). The status is `rejected` when the error is non-retryable (`ApplicationFailure.nonRetryable`), and `failed` for any other throw. The error is rethrown either way.

- [ ] **Step 1: Write the failing tests:**
  - `records a sent email with preview time, kind and plan`;
  - `records a failed attempt and rethrows it` (`fake.failNextTo('b@x.test')`);
  - `records a rejected attempt` (`fake.rejectTo`);
  - `entries() is newest first`.
- [ ] **Step 2: Run** `npx vitest run tests/preview/outbox.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** with the message "Preview outbox: every email attempt, stamped in preview time".

### Task 4: The runtime and the launcher

**Files:**
- Create: `preview/runtime.ts`, `preview/main.ts`, `preview/views/bar.ts`, and `preview/static/preview.css`, which the preview routes serve at `/preview/static/preview.css`.
- Test: `tests/preview/runtime.test.ts`, `tests/preview/support.ts` (`scenarioDbUrl()` creates `<test db>_scenarios` if missing and migrates it).

**Interfaces:**
- **Consumes:** Tasks 2–3; `createApp`, `createActivities`, `createPlanWorkflows`, `TASK_QUEUE`, `createDb` and `migrate` from `src/`.
- **Produces:**
  - `type RuntimeOptions = { databaseUrl: string; scenarioDatabaseUrl: string; baseUrl: string }`;
  - `startRuntime(options): Promise<Runtime>`;
  - `type Runtime = { fetch(req: Request): Promise<Response>; app: Hono; clock: PreviewClock; outbox: ReturnType<typeof createOutbox>; fakes: { email; suggest }; db: Db; seeded: SeededPlan[]; reset(): Promise<void>; stop(): Promise<void>; baseUrl: string }`.
  - `reset()` stops the worker and environment, truncates the browsing database (the same TRUNCATE as `tests/support/db.ts`'s `resetDb`, imported), starts fresh, and re-seeds. It's guarded so concurrent requests wait.
- **App deps:** `now: clock.now`, `suggestPlanCall: fakes.suggest.call` (the fixture read from `good.json`), `sendEmail: outbox.send`, `planWorkflows: createPlanWorkflows(env.client)`.
- **The outer Hono app:**
  - `/preview/*` goes to the preview routes (Tasks 5, 7, 8);
  - the bar middleware injects `barHtml(state)` after `<body…>` in `text/html` responses;
  - everything else goes to the calvin app.
- **`main.ts`:**
  - embedded Postgres on `PREVIEW_PG_PORT` in `.factory/preview-pgdata`, wiped first;
  - create both databases and migrate;
  - `startRuntime`;
  - `serve({ fetch, hostname: PREVIEW_HOST, port: PREVIEW_PORT })`;
  - print `calvin preview: ${baseUrl}/preview`;
  - stop everything on SIGINT and SIGTERM.

- [ ] **Step 1: Write the failing tests:**
  - `serves the real app` (`GET /` is 200 and contains `Suggest a plan`);
  - `healthz is ok`;
  - `app pages carry the preview bar linking to /preview, /preview/outbox and /preview/scenarios` (the bar's markup has no inline `style=` or `<script>`);
  - `refuses a Temporal address on port 7233` (`assertNotDefaultTemporal('127.0.0.1:7233')` throws `refusing Temporal on port 7233`; `'127.0.0.1:41234'` doesn't);
  - `a POST from another origin is 403`;
  - `startRuntime's start URL is baseUrl + '/preview'`.
- [ ] **Step 2: Run** `npx vitest run tests/preview/runtime.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the runtime, the bar view, the stylesheet and `main.ts`. `reset` and `seeded` start empty, and Task 6 fills the seed.
- [ ] **Step 4: Run** the tests, then the launcher locally: `PREVIEW_PORT=8091 node preview/main.ts`, and `curl -s localhost:8091/healthz` gives `ok`. Expected: PASS. It prints the start URL and refuses nothing on a free port.
- [ ] **Step 5: Commit** with the message "Preview runtime: the real app on fakes and a time-skipping Temporal".

### Task 5: Clock, reset and switch routes

**Files:** Create `preview/routes.ts`. Test: `tests/preview/routes.test.ts`.

**Interfaces:** Produces `previewRoutes(rt: Runtime): Hono`, mounted at `/preview`:

| Route | Behaviour |
|---|---|
| `POST /clock` | Form `skip=1h\|1d\|next`, then 303 back to `Referer` or `/preview` |
| `POST /reset` | 303 to `/preview` |
| `POST /switches` | Form `suggestFails=1`, `failOnce=<email>`, `reject=<email>` |
| `GET /static/preview.css` | The preview stylesheet |

These POSTs are preview-only. They check `Sec-Fetch-Site`/`Origin` the same way: the app's `csrf` already covers every POST through the outer app, so mount the preview routes after it.

`next` skips to `min(deadline, reminder24, morning, checkIn)` after now across open and confirmed plans, using `computeSchedule`, plus 1 second. With nothing upcoming, it does nothing.

- [ ] **Step 1: Write the failing tests:**
  - `skip=1h moves the bar's time by an hour`;
  - `skip=next lands just past the earliest upcoming plan time`;
  - `suggestFails makes the next suggestion a fallback card` (POST `/suggest`, then follow the redirect, which contains the fallback notice);
  - `reset leaves only a fresh seed` (Review Focus 3: the outbox entries all come from after the reset, and the plan count equals `seeded.length`).
- [ ] **Step 2: Run** `npx vitest run tests/preview/routes.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** with the message "Preview controls: skip time, reset, and the fakes' switches".

### Task 6: The seed

**Files:** Create `preview/seed.ts`. Test: `tests/preview/seed.test.ts`.

**Interfaces:**
- **Produces:**
  - `type SeededPlan = { key: string; epic: 1|2|3|4|5; title: string; venue: string; publicToken: string; manageToken: string; checkInToken: string; withdrawTokens: Record<string, string>; expect: { display: DisplayState; emails?: string[] } }`;
  - `seed(rt: Pick<Runtime, 'fetch' | 'clock' | 'db' | 'fakes' | 'baseUrl'>): Promise<SeededPlan[]>`.
- **Driving the app:** everything goes through the real routes, using `rt.fetch` with `Sec-Fetch-Site: same-origin`:
  - publish: `POST /plans`, with a distinct `X-Real-IP` per publish, keeping well under 3 per IP;
  - commit: `POST /p/:t/commit`;
  - withdraw: `POST /w/:t`;
  - call-off: `POST /m/:t/call-off`;
  - check-in answers: `GET /c/:t/:q/:a`.
- **Tokens** are read from the database after each publish (`plans` and `commits` by venue). Venues are unique and say the state.
- **Times:** `T0` is now, and `Tf` is `localOn(T0, 12, 3)` (noon, three days on).
  - Phase 1 at `T0`: publish everything, commit and withdraw.
  - Then `skip(Tf − now)`.
  - Phase 2: check-in answers, the post-confirmation call-off, and the "too late" call-off attempt.

The seeded plans (`key` → the expected display at `Tf`):

| Key | Expected display | Notes |
|---|---|---|
| `open-alone` | `needs_more` | 1 of 3 |
| `open-one-short` | `needs_more` | 2 of 3 |
| `open-withdrawn` | `needs_more` | Someone committed and withdrew; can come back |
| `on-early` | `on` | Gathering at `Tf+3d`, no reminders yet |
| `on-24h-sent` | `on` | Gathering at `Tf+20h` local 08:00, so no morning reminder; the 24h one is sent |
| `on-morning-sent` | `on` | Gathering on `Tf`'s day at 14:00; 24h and morning reminders sent |
| `happening-now` | `happening_now` | Gathering at `Tf−1h` |
| `check-in-waiting` | `was_on` | Gathering on day `T0+1` at 18:00; check-in sent, unanswered |
| `check-in-happened` | `was_on` | Answered happened yes, attended yes |
| `check-in-did-not-happen` | `was_on` | Answered happened no |
| `missed-minimum` | `not_this_time` | Minimum 4, deadline before `Tf`; called off at the deadline |
| `called-off-early` | `not_this_time` | The creator called off while open |
| `called-off-after-on` | `not_this_time` | Confirmed, then called off in phase 2 |
| `too-late` | `happening_now` | The call-off attempt in phase 2 gives the too-late notice |
| `rejected-email` | `on` | One committer's address is `rejectTo`'d before its commit |
| `from-old` | `needs_more` | Published from `called-off-early` via `/m/:t/new` (3.6) |

The create-page states, the published page, closed-commit, the 404 and the error pages are tour links, not plans (Task 7).

- [ ] **Step 1: Write the failing tests:**
  - `every seeded plan shows its expected display state` (`displayState(loadPublicPlan…, rt.clock.now())` equals `expect.display`);
  - `the reminder plans got their reminders` (the outbox kinds per `planId` include `reminder_24h` / `reminder_morning` as listed);
  - `check-in answers are recorded`;
  - `the rejected address shows rejected and the other committers sent` (Review Focus 5);
  - `a fourth publish from one IP in an hour is rate-limited, and +1h lets the next through` (Review Focus 2).
- [ ] **Step 2: Run** `npx vitest run tests/preview/seed.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**, and wire `seed` into `startRuntime` and `reset`.
- [ ] **Step 4: Run.** Expected: PASS. Note the test's run time in the ledger. If it's over 60s, ledger a ruling to raise `testTimeout` for this file only.
- [ ] **Step 5: Commit** with the message "Preview seed: a plan in every Epic 1–5 state, reached through the real routes".

### Task 7: The outbox, metrics and tour pages

**Files:** Create `preview/views/outbox-page.ts`, `preview/views/metrics-page.ts`, `preview/views/tour-page.ts`, and extend `preview/routes.ts`. Test: `tests/preview/pages.test.ts`.

**Interfaces:**
- **Consumes:** `OutboxEntry`, `SeededPlan`, and `trialQueries()` from `tests/support/trial-metrics.ts`.
- **Routes:**
  - `GET /preview`: the tour;
  - `GET /preview/outbox?to=&plan=`;
  - `GET /preview/metrics`.
- **Views** use `layout()` from `src/web/views/layout.ts` (`noindex`) and `hono/html`. URLs in the email text are linkified only when they start with `baseUrl`.
- **The tour:**
  - sections: Publish, Commit, Emails, Reminders, Check-in, Call-off, Trial metrics;
  - each links to the seeded plans by `key`, and to the outbox filtered by their `planId`;
  - links to the create-page states: `/`, plus how to reach the card, the fallback (the switch), the errors (submit empty), and rate-limited (publish four times);
  - links to a 404 (`/p/not-a-token`) and to closed commit (`missed-minimum`'s public page);
  - "Not shown on fakes": the spec's Known limits list, verbatim.

- [ ] **Step 1: Write the failing tests:**
  - `the tour links every seeded plan's public and manage page`;
  - `the tour lists "Not shown on fakes" with the wall-clock now() limit`;
  - `the outbox shows subject, to, time and a clickable manage link`;
  - `the outbox filters by plan`;
  - `metrics shows one table per trial query and no error` (every statement ran).
- [ ] **Step 2: Run** `npx vitest run tests/preview/pages.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** The stylesheet keeps everything in one column at 360px (`max-width:100%`, `overflow-wrap:anywhere` on email bodies and tables in a scroll box).
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** with the message "Preview pages: tour, outbox as received, trial metrics".

### Task 8: Scenarios and timelines

**Files:** Create `preview/scenarios/runner.ts`, `preview/scenarios/timeline.ts`, `preview/scenarios/index.ts` (the list) and one file per scenario (`whole-life.ts`, `misses-minimum.ts`, `creator-calls-off.ts`, `late-committer.ts`, `send-fails.ts`, `lost-call-off.ts`, `short-notice.ts`), plus `preview/views/scenario-pages.ts`. Test: `tests/preview/scenarios.test.ts`.

**Interfaces:**
- **Scenario:** `type Scenario<I> = { id: string; title: string; summary: string; inputs: z.ZodType<I>; run(ctx: ScenarioContext, input: I): Promise<void> }`.
- **ScenarioContext:** `{ fetch; clock: PreviewClock; email: ReturnType<typeof fakeEmail>; db: Db; publish(form: Partial<Record<string,string>>): Promise<{ planId; publicToken; manageToken }>; commit(publicToken, name, email); callOffInDbOnly(manageToken) }`. It's built per run on a fresh `TestWorkflowEnvironment`, a fresh `createApp` over `scenarioDatabaseUrl` (emptied first), and an outbox. `callOffInDbOnly` calls the domain `callOff` without signalling (scenario 6).
- **The runner:** `runScenario(rt, scenario, input): Promise<RunResult>`. Runs are serialized. At the end it awaits the workflow result (which unlocks skipping) and renders snapshots.
- **RunResult:** `{ n; scenarioId; input; entries: TimelineEntry[]; pages: { public: string; manage: string }; error?: string }`.
- **TimelineEntry:** `{ at: Temporal.Instant; source: 'workflow' | 'event' | 'email' | 'action'; text: string }`.
  - Workflow entries come from `handle.fetchHistory()` events: timer started and fired, activity scheduled, failed (with the attempt number) and completed, signal received, workflow completed.
  - Event rows are stamped by wrapping each activity: after it returns or throws, rows with an id above the last seen get `Context.current().info.currentAttemptScheduledTimestampMs`.
  - Rows from the runner's own actions get `clock.now()` at the action.
  - Sorted by `at`, then by insertion.
- **Routes:** `GET /preview/scenarios` (list with forms), `POST /preview/scenarios/:id` (runs, then 303 to the run), `GET /preview/scenarios/runs/:n` (timeline with `T+` times relative to publish, plus the two pages in `<iframe sandbox srcdoc>`). Runs are kept in memory, the last 20.

- [ ] **Step 1: Write the failing tests:**
  - `whole life: timeline holds, in order, published, confirmed, email confirmed, reminder_24h, reminder_morning, check_in, check_in.answered, workflow completed`;
  - `misses minimum: called off at the deadline and a not_this_time email per committer`;
  - `send fails once: an activity failure with attempt 1, then the email sent`;
  - `rejected address: that email rejected, the others sent`;
  - `lost call-off signal: no signal on the timeline, not_this_time still sent`;
  - `short notice (gathering in 5h): no reminder_24h`;
  - `bad input re-renders 422 with the message` (Review Focus 4: `minimum=0`);
  - `a run doesn't touch the browsing database` (the browsing plan count is unchanged).
- [ ] **Step 2: Run** `npx vitest run tests/preview/scenarios.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the runner and the timeline, then each scenario. Each scenario's inputs and defaults are in the spec's list.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** with the message "Preview scenarios: run behaviour with no screen, and see its timeline".

### Task 9: Whole-suite check, try it, and the PR

- [ ] **Step 1: Run** `npx vitest run` and `npx tsc --noEmit`. Expected: all pass, and tsc clean.
- [ ] **Step 2: Start it:** `PREVIEW_PORT=8091 npm run preview`, then walk the tour at 360px with `curl`. Check:
  - every tour link is 200 (or the intended 404);
  - the outbox lists the seed's emails;
  - one run of each scenario finishes.

  Stop it, and confirm `git status` shows nothing generated.
- [ ] **Step 3: Final review**, per executing-plans.
- [ ] **Step 4: Open the PR.** The body covers:
  - what it is, and how to start it;
  - what isn't shown, and why;
  - the wall-clock `now()` finding (the files and lines: `src/domain/plans.ts` `resolveDeadline` `calledOffAt`, `recordCheckInAnswer` `answeredAt`, `src/email/send.ts` `sentAt`, event `createdAt` default);
  - spend.
