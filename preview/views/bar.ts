import { html } from 'hono/html';
import { formatWhen } from '../../src/domain/time.ts';

/** The strip on top of every page in the preview: preview time, skips, and links back to the preview pages. */
export function barHtml({ now, outboxCount }: { now: Temporal.Instant; outboxCount: number }): string {
  return html`<link rel="stylesheet" href="/preview/static/preview.css" />
<nav class="preview-bar" aria-label="Preview">
  <p class="pb-time"><strong>Preview</strong> · <span>${formatWhen(now)}</span></p>
  <form method="post" action="/preview/clock" class="pb-skip">
    <button name="skip" value="1h">+1 hour</button>
    <button name="skip" value="1d">+1 day</button>
    <button name="skip" value="next">Next event</button>
  </form>
  <p class="pb-links"><a href="/preview">Tour</a> <a href="/preview/outbox">Outbox (${outboxCount})</a> <a href="/preview/scenarios">Scenarios</a></p>
</nav>`.toString();
}
