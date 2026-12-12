import { html, raw } from 'hono/html';
import type { HtmlEscapedString } from 'hono/utils/html';
import { formatWhen } from '../src/domain/time.ts';
import type { NextEvent } from './next-event.ts';
import type { OutboxEntry } from './outbox.ts';

/** Shown as the sender; the preview sends nothing, so this is no real address. */
export const PREVIEW_EMAIL_FROM = 'calvin <plans@send.calvin.example>';

const inboxHref = (to: string) => `/preview/inbox?to=${encodeURIComponent(to)}`;
const emails = (n: number) => (n === 1 ? '1 email' : `${n} emails`);

export const PREVIEW_STYLESHEET = '<link rel="stylesheet" href="/preview/static/preview.css" />';

/** The one thing the preview adds to calvin's own pages: a small link in the corner to the inbox. */
export function cornerHtml(count: number): string {
  return `<a class="preview-corner" href="/preview">Inbox · ${count}</a>`;
}

/** The preview's page: its time, skip ahead, and everyone with mail. */
export function previewPage({
  now,
  next,
  recipients,
}: {
  now: Temporal.Instant;
  next: NextEvent | null;
  recipients: { to: string; count: number }[];
}): HtmlEscapedString {
  return html`<main class="pv">
    <p class="pv-top"><a href="/">← Back to calvin</a></p>
    <h1>Inbox and time</h1>
    <p class="pv-note">Emails go nowhere here: everything calvin sends lands below. Time only moves when you skip ahead.</p>

    <section class="pv-card" aria-labelledby="time">
      <h2 id="time">Preview time</h2>
      <p class="pv-now">${formatWhen(now)}</p>
      <form method="post" action="/preview/clock" class="pv-skip">
        ${next
          ? html`<button class="btn btn-primary" name="skip" value="next">Skip to the next thing</button>
              <p class="pv-next">${next.label}, ${formatWhen(next.at)}</p>`
          : html`<p class="pv-next">Nothing is coming up. Make a plan to have a deadline to skip to.</p>`}
        <div class="pv-small">
          <button class="btn btn-secondary" name="skip" value="1h">+1 hour</button>
          <button class="btn btn-secondary" name="skip" value="1d">+1 day</button>
        </div>
      </form>
    </section>

    <section aria-labelledby="inboxes">
      <h2 id="inboxes">Inboxes</h2>
      ${recipients.length === 0
        ? html`<p class="pv-note">No emails yet. Make a plan on calvin and they'll show up here.</p>`
        : html`<ul class="pv-people">
            ${recipients.map(
              (r) => html`<li><a href="${inboxHref(r.to)}"><span>${r.to}</span><span class="pv-count">${emails(r.count)}</span></a></li>`,
            )}
          </ul>`}
    </section>
  </main>` as HtmlEscapedString;
}

const escape = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');

/** The email text, escaped, with links into this preview made clickable (they work here, as in the real email). */
export function linkify(text: string, baseUrl: string): HtmlEscapedString {
  const pattern = new RegExp(`${baseUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/[^\\s<>"']*`, 'g');
  let out = '';
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    out += escape(text.slice(last, match.index));
    const url = escape(match[0]);
    out += `<a href="${url}">${url}</a>`;
    last = match.index + match[0].length;
  }
  out += escape(text.slice(last));
  return raw(out);
}

const NOT_DELIVERED: Record<Exclude<OutboxEntry['status'], 'sent'>, string> = {
  failed: 'Not delivered yet. calvin will try again.',
  rejected: 'Not delivered. The address was refused.',
};

/** One person's mail, oldest first, as their mail app would show it. */
export function inboxPage({ to, entries, baseUrl }: { to: string; entries: OutboxEntry[]; baseUrl: string }): HtmlEscapedString {
  return html`<main class="pv">
    <p class="pv-top"><a href="/preview">← All inboxes</a></p>
    <h1 class="pv-to">${to}</h1>
    ${entries.length === 0
      ? html`<p class="pv-note">No emails for ${to} yet.</p>`
      : entries.map(
          (e) => html`<article class="mail">
            <header>
              <p class="mail-from"><span>${PREVIEW_EMAIL_FROM}</span><time>${formatWhen(e.at)}</time></p>
              <h2>${e.subject}</h2>
              ${e.status === 'sent' ? '' : html`<p class="mail-failed">${NOT_DELIVERED[e.status]}</p>`}
            </header>
            <pre>${linkify(e.text, baseUrl)}</pre>
          </article>`,
        )}
  </main>` as HtmlEscapedString;
}

/** What a refused form shows: almost always, the page was opened at another address than the preview's own. */
export function wrongAddressPage(startUrl: string, status: number): HtmlEscapedString {
  return html`<main class="pv">
    <h1>${status === 403 ? 'Open the preview at its own address' : 'Something went wrong'}</h1>
    <p>
      ${status === 403
        ? 'The preview only accepts forms from the address it was started for, and this page was opened at another one.'
        : 'The preview hit an error. Try again, or restart it.'}
      Open <a href="${startUrl}">${startUrl}</a> and try again.
    </p>
  </main>` as HtmlEscapedString;
}
