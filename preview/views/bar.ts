import { html } from 'hono/html';
import { formatWhen } from '../../src/domain/time.ts';

/** The strip on top of every page in the preview: preview time, skips, and links back to the preview pages. */
export function barHtml({ now, outboxCount, back }: { now: Temporal.Instant; outboxCount: number; back: string }): string {
  return html`<link rel="stylesheet" href="/preview/static/preview.css" />
<nav class="preview-bar" aria-label="Preview">
  <p class="pb-time"><strong>Preview</strong> · <span>${formatWhen(now)}</span></p>
  <form method="post" action="/preview/clock" class="pb-skip">
    <input type="hidden" name="back" value="${back}" />
    <button name="skip" value="1h">+1 hour</button>
    <button name="skip" value="1d">+1 day</button>
    <button name="skip" value="next">Next event</button>
  </form>
  <p class="pb-links"><a href="/preview">Tour</a> <a href="/preview/outbox">Outbox (${outboxCount})</a> <a href="/preview/scenarios">Scenarios</a></p>
</nav>`.toString();
}

/** What a refused control shows: almost always, the page was opened at another address than the preview's own. */
export function wrongAddressPage(startUrl: string, status: number) {
  return html`<main class="pv">
    <h1>${status === 403 ? 'Open the preview at its own address' : 'Something went wrong'}</h1>
    <p>
      ${status === 403
        ? 'The preview only accepts forms from the address it was started for, and this page was opened at another one.'
        : 'The preview hit an error. Try again, or restart it.'}
      Open <a href="${startUrl}">${startUrl}</a> and try again.
    </p>
  </main>`;
}
