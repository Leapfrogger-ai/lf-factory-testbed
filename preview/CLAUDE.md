# preview/

Runs the real calvin app on fakes, so the operator can try a release on their phone before it's deployed (lf-factory idea 16, step A). Start it with `npm run preview`: `main.ts` (launcher), `runtime.ts` (app, worker and Temporal's time-skipping test server), `seed.ts` (a plan in every state), `scenarios/` (behaviour with no screen, with timelines), `views/` and `routes.ts` (the tour, outbox, metrics and controls under `/preview`).

- It uses only the fakes in `tests/support/fakes.ts`. Don't write new fakes here.
- It's never deployed and never imported by `src/`: the Dockerfile doesn't copy it, `.dockerignore` lists it, and its dependencies are devDependencies. `tests/guardrails-layout.test.ts` enforces this.
- It needs no secret and never connects to a Temporal server on port 7233.
- Each release extends this folder. There are no per-epic copies. Nothing it generates (database, screenshots, pages) is committed: the database lives in `.factory/`, and release notes and recordings go on the `preview-*` GitHub Release.
- Its tests are in `tests/preview/`.
