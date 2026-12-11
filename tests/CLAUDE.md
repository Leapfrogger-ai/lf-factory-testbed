# tests/

calvin's test suite, plus its support code. The fakes in `support/fakes.ts` (email, suggestions, plan workflows, clock) are the only fakes in the repo: tests use them, and `preview/` reuses them to run the app without real accounts. Add a fake here, never in `preview/` or `src/`.

Everything here is never imported by `src/` app code and never shipped: the Dockerfile doesn't copy it, `.dockerignore` lists it, and `tests/guardrails-layout.test.ts` fails CI otherwise. (`src/**/*.test.ts` files are tests too, so they may use `support/`.)
