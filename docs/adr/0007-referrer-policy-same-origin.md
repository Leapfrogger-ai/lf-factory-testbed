---
status: accepted
initiative: calvin
decided: factory-builder (the orchestrator asked for a fix in src, "your call how"), 2026-12-12
---

# Referrer-Policy is same-origin, not no-referrer

calvin sent `Referrer-Policy: no-referrer` so that capability tokens in its URLs never reach venue or map sites (architecture, Security). Under that policy, browsers send `Origin: null` when they post a form, and calvin's csrf check (hono `csrf({ origin: baseUrl })`) rejects that.

The check also passes on `Sec-Fetch-Site: same-origin`. Browsers send that header to https sites and to localhost, which is why the forms worked there. Over plain http to any other address, such as the preview on a LAN address, they send neither header, so every form got a 403. An older browser without Sec-Fetch headers would fail the same way in production.

`same-origin` sends the full URL as Referer only to calvin itself, and nothing to other sites, so tokens still never leak to venue or map links. With it, browsers send the page's real Origin on a form post, and the check passes. calvin doesn't log the Referer.

`tests/e2e/forms-in-browser.test.ts` submits every form from real Chrome over plain http on a name that isn't localhost, the case where only Origin counts, so this can't come back unnoticed.
