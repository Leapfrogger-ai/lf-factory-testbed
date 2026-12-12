# preview/

Runs calvin itself on fakes, so the operator can use a release end to end before it's deployed (lf-factory idea 16: a release is a sprint review of a slice). Start it with `npm run preview`. The address it prints is calvin's own home page.

- **Files:**
  - `main.ts` launches it.
  - `runtime.ts` holds the app, the worker and Temporal's time-skipping test server.
  - `routes.ts` and `views.ts` serve `/preview`.
- **What it adds:** only what's needed to use calvin without real accounts. That is an inbox (`/preview`, `/preview/inbox?to=`), where every email the fake mailer "sent" shows up with working links, and skip ahead (`POST /preview/clock`). calvin's own pages get one small corner link to the inbox and nothing else. Don't add tours, seeded data, scenarios or explanation pages.
- **One address:** calvin's forms only post from `PREVIEW_BASE_URL`, so any request that reaches the preview at another address (localhost, the machine's name) is redirected there first; a form already posted elsewhere goes to the home page.
- **Fakes:** it uses only the fakes in `tests/support/fakes.ts`. Don't write new fakes here.
- **Never shipped:** it's never deployed and never imported by `src/`. The Dockerfile doesn't copy it, `.dockerignore` lists it, and its dependencies are devDependencies. `tests/guardrails-layout.test.ts` enforces this.
- **No secrets:** it needs none, and it never connects to a Temporal server on port 7233.
- **Nothing generated is committed:** the database lives in `.factory/` and starts empty on every run.
- **Tests:** they are in `tests/preview/`.
