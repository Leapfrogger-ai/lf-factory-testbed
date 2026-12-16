# CLAUDE.md

Pointers only. Rules are in `CODING_STANDARDS.md`.

- Specs: `specs/calvin/` (brief, PRD, UX, architecture, database schema, API specification, test strategy); research findings in `specs/calvin/research/`
- Shared language: `GLOSSARY.md`
- Decisions: `docs/adr/`
- Hosting and deploys (the operator's job): `docs/deploy-runbook.md`, `.railway/railway.ts`, `Dockerfile`
- Try the app on fakes: `npm run preview` (`preview/CLAUDE.md`); fakes live in `tests/support/fakes.ts` (`tests/CLAUDE.md`)
- Standards: `CODING_STANDARDS.md`
- Test strategy: `specs/calvin/test-strategy.md`
- Commands: setup as in `.factory.toml`, test `npx vitest run` (no browser tests), build (type check) `npx tsc --noEmit`, browser tests `sh scripts/verify-box/browser-test.sh`, the app for a proof `sh scripts/verify-box/proof.sh` (`docs/verify-app/SKILL.md`)
