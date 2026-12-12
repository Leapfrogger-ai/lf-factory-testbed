# calvin preview as the working app: design

Replaces the show-and-tell parts of `2026-12-11-calvin-preview-design.md`. The brief came from the orchestrator (operator-approved) on 2026-12-11; how to build it was left to the builder.

## Intent

A release is a sprint review of a slice (lf-factory idea 16, PR #167). calvin is finished, so its release is the whole app. The operator opens calvin's real home page and uses it end to end (make a plan, invite people, answer as invitees, check in afterwards), on the fakes the preview already has. It is a working prototype, used rather than watched.

## Goals

- `npm run preview` serves calvin itself at `/`. The start address it prints is the home page.
- **Inbox:** every email the fake mailer "sent", grouped by recipient, oldest first. Each email's links open the app, so the operator can open Mia's invite and follow it in.
- **Skip ahead:** move the clock forward so a deadline, reminder or check-in arrives in minutes. The control says what comes next.
- **App times from the app's clock** (the earlier `now()` finding). Every time calvin stores comes from its own clock, so the preview's skipped time is consistent and the lateness metric isn't negative.

## Non-goals

- No story, tour, step cards, phone frames, scenarios, seeded plans, state catalogue, metrics, failure switches or explanation pages. All of them are removed.
- No new fakes, and no changes to how the app behaves.

## Anti-goals

- Links that go nowhere.
- Preview chrome that crowds the app's own pages.

## Constraints

Unchanged from the first preview:

- It is never deployed, and `src/` never imports `preview/` or `tests/`.
- Temporal is never on port 7233.
- It needs no secrets and is bound to the LAN through `PREVIEW_HOST`, `PREVIEW_PORT` and `PREVIEW_BASE_URL`.

## Approaches

**Preview controls**

1. **A small corner link on app pages** (chosen). One quiet pill in the corner, "Inbox · 3", leads to a separate `/preview` page with the inbox and skip ahead. Every HTML page needs the way out, and a single link is the least chrome that gives it.
2. A full bar on every page, as today. It is always in view but crowds the app, which goes against the brief.
3. Nothing on app pages, with the inbox as a separate address. The app is clean, but on a phone the operator has to keep a second tab open and remember the address.

**The clock fix**

1. **Activities get a `now` dependency** (chosen). The app already has `deps.now`; activities get the same, and the preview passes the time-skipping server's time. This needs no workflow change, so no versioning patch.
2. The workflow passes its own time to each activity. It changes the workflow code and needs a `patched()` id for in-flight runs.

The column defaults (`defaultNow()`) are dropped by a migration, so every insert must give its time. The type checker then catches any insert that forgets one. A guardrail test keeps Postgres `now()` and `defaultNow()` out of `src/`.

## Design

**Two PRs, stacked**

- **PR A (src)** is the clock fix:
  - Every write that stores a time takes it from `deps.now()`. That covers each `created_at`, `commits.updated_at`, `answered_at`, `sent_at` and the deadline's `called_off_at`.
  - Activities get `now`. `src/main.ts` passes the real clock.
  - A migration drops the `DEFAULT now()` on those columns. It only drops defaults; no data changes.
- **PR B (preview)** builds on A:
  - Removes `seed.ts`, `scenarios/`, the tour, outbox, metrics and scenario pages, the switches and Reset, along with their tests.
  - Keeps `runtime.ts`, `clock.ts`, `outbox.ts` (as the inbox's store), `suggest.ts` and the wrong-address page.
  - Injects a corner link on app pages, "Inbox · N" (the number of emails so far), into the HTML responses. It is small and fixed in the corner, with a 44px hit area and readable contrast.
  - `/preview` holds:
    - the preview time;
    - skip ahead: "Skip to the next thing", which says what it is (for example "Deadline for Coffee at Blue Bottle, Thu 12 Nov 10:00 AM"), plus +1 hour and +1 day;
    - the people who have mail, with counts;
    - a link back to calvin.
  - `/preview/inbox?to=<address>` shows that person's emails, oldest first:
    - each shows the subject, the time and the body with live links;
    - nothing shows template names or internal kinds;
    - a failed send is marked plainly.
  - Activities stamp times with the test server's time.

## Left to the builder

- Exact copy and styling of the corner link and the `/preview` page.
- **Restarting.** "Start over" is dropped, since the brief allows only the inbox and skip ahead. Restarting the process gives a fresh, empty app.
- **The fake suggestion** is the canned one, with its date moved to the coming Saturday. It is the same plan whatever the operator types. That is the fake standing in for the model; noted in the PR.
