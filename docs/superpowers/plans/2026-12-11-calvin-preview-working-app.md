# calvin preview as the working app: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Two things:
- calvin stores every time from its own clock (PR A);
- the preview is calvin itself, plus an inbox and skip ahead (PR B).

**Architecture:**
- **PR A** threads `now` through every write that stores a time, including activities, and drops the `DEFAULT now()` column defaults so the type checker demands a time on each insert.
- **PR B** strips the preview down to:
  - the runtime;
  - the clock;
  - an inbox at `/preview`;
  - one corner link injected into app pages.

**Tech Stack:** TypeScript on Node 26, Hono, Drizzle (Postgres), Temporal (`@temporalio/testing` time-skipping), vitest.

**Spec:** `docs/superpowers/specs/2026-12-11-calvin-preview-working-app-design.md`

## Global Constraints

- `src/` never imports `preview/` or `tests/`. Temporal is never on port 7233. No secrets.
- The preview binds to `PREVIEW_HOST`/`PREVIEW_PORT`, and its base address is `PREVIEW_BASE_URL`.
- PR B changes nothing in `src/`.
- No template names or internal kinds are shown to the operator. No links that go nowhere.
- Test command: `npx vitest run`. Types: `npx tsc --noEmit`.

## Review Focus

1. **A write that still uses wall time.** Every stored time equals the injected clock. The guardrail test greps `src/` for `now()`, `defaultNow(` and `$onUpdate`.
2. **The migration on an existing database.** It must only drop the defaults. Checked in Task 1 by running `migrate` over a database that already has rows.
3. **Activities during a skip.** Times come from the test server, not the lagging preview offset, so lateness is ≥ 0. Covered by the workflow test in Task 2.
4. **An address with odd characters in `?to=`.** It is escaped; an unknown address gives an empty inbox with a way back, never a 500. Covered in Task 4.
5. **"Skip to the next thing" when nothing is ahead.** The button is not shown, and only +1 hour and +1 day remain. Covered in Task 5.

---

## PR A: branch `fix/app-clock` from `origin/main`

### Task 1: Domain writes use the app's clock, and the defaults are gone

**Files:**
- Modify: `src/db/schema.ts`, `src/domain/events.ts`, `src/domain/plans.ts`, `src/domain/suggestions.ts`
- Create: `drizzle/0001_*.sql` (from `npx drizzle-kit generate`)
- Test: `tests/guardrails-layout.test.ts`, `src/domain/plans.test.ts`, and the callers of `resolveDeadline` in tests

**Interfaces:**
- Produces:
  - `appendEvent(tx, event: { planId; commitId?; at: Temporal.Instant } & EventData)`;
  - `resolveDeadline(db: Db, planId: string, at: Temporal.Instant)`.
- Every insert passes `createdAt` (and `updatedAt`/`answeredAt` where the table has them).

- [ ] **Step 1: Failing tests**
  - Guardrail: no file under `src/` (tests excluded) matches `` sql`now()` ``, `defaultNow(` or `$onUpdate(`.
  - In `plans.test.ts`, with `now = fixedClock('2031-03-01T12:00:00Z')`:
    - publish, then a commit: `plans.created_at`, `commits.created_at`/`updated_at` and every `events.created_at` equal that instant;
    - withdraw at a second fixed instant: `commits.updated_at` equals it;
    - replace a check-in answer at a later instant: `answered_at` equals it;
    - `resolveDeadline(db, id, at)` sets `called_off_at` to `at`, and its event's `created_at` too.
- [ ] **Step 2:** Run `npx vitest run tests/guardrails-layout.test.ts src/domain/plans.test.ts`. Expected: FAIL, because the rows hold wall time and the grep matches.
- [ ] **Step 3: Implement**
  - Remove `.defaultNow()` and `$onUpdate` from the schema.
  - Generate the migration and check it is only `ALTER COLUMN ... DROP DEFAULT`.
  - Fix every `tsc` error by passing `deps.now()` (or `at`).
  - Update test callers of `resolveDeadline` to pass an instant (the test's clock).
- [ ] **Step 4:** Run `npx vitest run` and `npx tsc --noEmit`. Expected: green, apart from the activity and email sites that Task 2 covers (`tsc` must be clean before committing, so Tasks 1 and 2 may share the commit).
- [ ] **Step 5:** Commit.

### Task 2: Email sends and activities use a `now` dependency

**Files:**
- Modify: `src/email/send.ts`, `src/temporal/activities.ts`, `src/temporal/worker.ts`, `src/main.ts`, `src/web/routes/create.ts`, `preview/runtime.ts`, `preview/scenarios/runner.ts` (wiring only; PR B removes the runner)
- Test: `src/email/send.test.ts`, `src/temporal/activities.test.ts`, `tests/workflow/plan-workflow.test.ts`, `tests/trial-metrics.test.ts`

**Interfaces:**
- Produces:
  - `sendOnce(deps: { db; sendEmail; baseUrl; now: () => Temporal.Instant | Promise<Temporal.Instant> }, ...)`;
  - `createActivities(deps: { db; sendEmail; baseUrl; now: () => Temporal.Instant | Promise<Temporal.Instant> })`;
  - `startWorker` deps gain `now`.
- `main.ts` passes `() => Temporal.Now.instant()`. The preview passes `serverNow(env)`.

- [ ] **Step 1: Failing tests**
  - `sendOnce` with a fixed `now` stamps `email_sends.created_at`, `sent_at` and the `email.sent` event at that instant.
  - The `resolveDeadline` activity with a fixed `now` stamps `called_off_at`.
  - In the workflow test on the time-skipping server, a plan that misses its minimum has `called_off_at - commit_deadline_at` between 0 and 1 minute.
- [ ] **Step 2:** Run those files. Expected: FAIL.
- [ ] **Step 3:** Implement. `await deps.now()` at each write.
- [ ] **Step 4:** Run the full suite and `tsc`. Expected: green.
- [ ] **Step 5:** Commit. Push, then open PR A.

## PR B: branch `preview/working-app`, stacked on `fix/app-clock`

### Task 3: Remove the show and serve calvin at `/`

**Files:**
- Delete:
  - `preview/seed.ts`, `preview/scenarios/`;
  - `preview/views/{tour-page,metrics-page,scenario-pages,outbox-page,bar}.ts`;
  - `tests/preview/{seed,scenarios,pages}.test.ts`.
  - Keep `tests/support/trial-metrics.ts` (its own test uses it).
- Modify: `preview/runtime.ts` (no seeder, scenarios or reset; `startUrl` = `${baseUrl}/`), `preview/main.ts` (one database), `preview/routes.ts`, `tests/preview/{runtime,routes}.test.ts`, `preview/CLAUDE.md`
- Create: `preview/views/wrong-address.ts` (the kept `wrongAddressPage`)

- [ ] **Step 1: Failing test.** In `runtime.test.ts`:
  - `rt.startUrl` is `${baseUrl}/`;
  - `GET /` is calvin's home page (it contains the app's create form);
  - `GET /preview/scenarios`, `/preview/metrics` and `POST /preview/reset` return 404.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Delete and simplify.
- [ ] **Step 4:** Run the suite and `tsc`. Expected: green.
- [ ] **Step 5:** Commit.

### Task 4: Inbox by person

**Files:**
- Create: `preview/views/inbox-page.ts`
- Modify: `preview/outbox.ts` (add `recipients(): { to: string; count: number }[]` in order of first email; `entriesTo(to): OutboxEntry[]` oldest first), `preview/routes.ts`
- Test: `tests/preview/outbox.test.ts`, `tests/preview/routes.test.ts`

- [ ] **Step 1: Failing tests**
  - `recipients()` and `entriesTo()` behave as above.
  - `GET /preview` lists each recipient linking to `/preview/inbox?to=<encoded>`.
  - `GET /preview/inbox?to=mia@example.com`:
    - shows Mia's subjects, oldest first;
    - shows links into the app as `<a>`;
    - never shows kind names (`manage_link`, `reminder_24h` …).
  - An unknown address gets a 200 with "No emails for … yet" and a link to `/preview`.
  - `?to=<script>` comes back escaped.
  - A failed send says "Not delivered".
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. Reuse `linkify` (moved into `inbox-page.ts`).
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit.

### Task 5: Skip ahead and the corner link

**Files:**
- Create: `preview/views/corner.ts`, `preview/next-event.ts` (`nextEvent(rt): Promise<{ at: Temporal.Instant; label: string } | null>`, which labels the event as deadline, reminder or check-in with the plan's format and venue)
- Modify: `preview/routes.ts` (`POST /preview/clock` with `skip` = `1h` | `1d` | `next`; back to `/preview`), `preview/runtime.ts` (inject the corner link into app HTML only, not `/preview` pages), `preview/static/preview.css`
- Test: `tests/preview/routes.test.ts`, `tests/preview/runtime.test.ts`

- [ ] **Step 1: Failing tests**
  - App pages contain a single `<a class="preview-corner" href="/preview">` with the email count. `/preview` pages don't.
  - `/preview` shows the preview time and "Skip to the next thing" naming the next event, for example "Deadline · Coffee at Blue Bottle".
  - When no plan is open or confirmed, it shows only +1 hour and +1 day.
  - Posting `next` moves past that event, and the deadline email appears in the inbox.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement the corner link:
  - fixed bottom-right;
  - at least 44px tall;
  - dark pill with ≥ 4.5:1 contrast;
  - "Inbox · N".
- [ ] **Step 4:** Run the suite and `tsc`. Expected: green.
- [ ] **Step 5:** Commit.

### Task 6: Run it for real, then open the PR

- [ ] Start on a spare port with the LAN settings, then go through the whole flow at 360px and at laptop width:
  1. make a plan;
  2. open the public link and commit as Mia and Raj;
  3. open the inbox;
  4. skip to the check-in;
  5. answer it.
- [ ] Final review against the spec, then push and open PR B. When CI is green, swap the :8090 preview over to this branch with the orchestrator's OK and report over Herdr.
