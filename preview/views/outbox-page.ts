import { html, raw } from 'hono/html';
import type { HtmlEscapedString } from 'hono/utils/html';
import { formatWhen } from '../../src/domain/time.ts';
import type { OutboxEntry } from '../outbox.ts';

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

const STATUS: Record<OutboxEntry['status'], string> = {
  sent: '',
  failed: 'Failed (Temporal retries it)',
  rejected: 'Rejected (not retried; the others still go out)',
};

export function outboxPage({
  entries,
  baseUrl,
  emailFrom,
  filter,
}: {
  entries: OutboxEntry[];
  baseUrl: string;
  emailFrom: string;
  filter: { to?: string; planLabel?: string };
}): HtmlEscapedString {
  const heading = filter.planLabel ? `Emails for ${filter.planLabel}` : filter.to ? `Emails to ${filter.to}` : 'Every email sent';
  return html`<main class="pv">
    <h1>Outbox</h1>
    <p class="muted">
      ${heading}, newest first, as the recipient reads them. Nothing leaves this machine: the preview uses the test
      suite's fake email.${filter.to || filter.planLabel ? html` <a href="/preview/outbox">Show all</a>` : ''}
    </p>
    ${entries.length === 0 ? html`<p>No emails yet.</p>` : ''}
    ${entries.map(
      (e) => html`<article class="mail" id="mail-${e.n}">
        <header>
          <div>From ${emailFrom}</div>
          <div>To <a href="/preview/outbox?to=${encodeURIComponent(e.to)}">${e.to}</a> · ${formatWhen(e.at)}</div>
          <h3>${e.subject}</h3>
          <div><a href="/preview/outbox?plan=${e.planId}">This plan's emails</a> · ${e.kind}</div>
          ${e.status === 'sent' ? '' : html`<div class="status-${e.status}">${STATUS[e.status]}</div>`}
        </header>
        <pre>${linkify(e.text, baseUrl)}</pre>
      </article>`,
    )}
  </main>` as HtmlEscapedString;
}
