import { html } from 'hono/html';
import type { HtmlEscapedString } from 'hono/utils/html';

export type MetricResult = { sql: string; rows: Record<string, unknown>[] } | { sql: string; error: string };

const cell = (value: unknown) =>
  value === null || value === undefined ? '—' : value instanceof Date ? value.toISOString() : typeof value === 'object' ? JSON.stringify(value) : String(value);

export function metricsPage(results: MetricResult[]): HtmlEscapedString {
  return html`<main class="pv">
    <h1>Trial metrics</h1>
    <p class="muted">
      calvin has no metrics screen (FR029): the operator runs the SQL in the database schema's "Trial metric queries".
      These are those same queries, run now against the preview's seeded plans. The suggestion numbers come from the one
      canned suggestion, and the Postgres <code>now()</code> timestamps are wall time, not preview time.
    </p>
    ${results.map(
      (r, i) => html`<section>
        <h2>Query ${i + 1}</h2>
        <details><summary>SQL</summary><pre class="scroll">${r.sql}</pre></details>
        ${'error' in r
          ? html`<p class="status-failed">Failed: ${r.error}</p>`
          : html`<div class="scroll">
              <table>
                <tr>${Object.keys(r.rows[0] ?? { 'no rows': '' }).map((k) => html`<th>${k}</th>`)}</tr>
                ${r.rows.map((row) => html`<tr>${Object.values(row).map((v) => html`<td>${cell(v)}</td>`)}</tr>`)}
              </table>
            </div>`}
      </section>`,
    )}
  </main>` as HtmlEscapedString;
}
