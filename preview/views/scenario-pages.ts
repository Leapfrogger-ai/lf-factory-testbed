import { html } from 'hono/html';
import type { HtmlEscapedString } from 'hono/utils/html';
import { formatWhen } from '../../src/domain/time.ts';
import type { RunResult } from '../scenarios/runner.ts';
import type { Scenario } from '../scenarios/scenario.ts';

/** "T+2d 03:05" after the run began. */
export function since(start: Temporal.Instant, at: Temporal.Instant): string {
  const minutes = Math.max(0, Math.floor((at.epochMilliseconds - start.epochMilliseconds) / 60_000));
  const days = Math.floor(minutes / 1440);
  const hh = String(Math.floor((minutes % 1440) / 60)).padStart(2, '0');
  const mm = String(minutes % 60).padStart(2, '0');
  return `T+${days > 0 ? `${days}d ` : ''}${hh}:${mm}`;
}

function form(s: Scenario<any>, values?: Record<string, string>) {
  return html`<form method="post" action="/preview/scenarios/${s.id}" class="inputs">
    ${s.fields.map((f) => {
      const value = values?.[f.name] ?? f.value;
      return html`<label>${f.label}
        ${f.type === 'select'
          ? html`<select name="${f.name}">${f.options!.map((o) => html`<option ${o === value ? 'selected' : ''}>${o}</option>`)}</select>`
          : html`<input type="number" name="${f.name}" value="${value}" min="${f.min}" max="${f.max}" inputmode="numeric" />`}
      </label>`;
    })}
    <button>Run it</button>
  </form>`;
}

export function scenariosPage({
  scenarios,
  runs,
  invalid,
}: {
  scenarios: Scenario<any>[];
  runs: RunResult[];
  invalid?: { id: string; errors: string[]; values: Record<string, string> };
}): HtmlEscapedString {
  return html`<main class="pv">
    <h1>Scenarios</h1>
    <p class="muted">
      Behaviour with no screen. Each run gets its own Temporal test server and database, so it never moves the plans
      you're browsing. Time skips on its own: a plan's whole life takes a few seconds.
    </p>
    ${scenarios.map(
      (s) => html`<section id="${s.id}">
        <h2>${s.title}</h2>
        <p>${s.summary}</p>
        ${invalid?.id === s.id ? html`<ul class="status-failed">${invalid.errors.map((e) => html`<li>${e}</li>`)}</ul>` : ''}
        ${form(s, invalid?.id === s.id ? invalid.values : undefined)}
      </section>`,
    )}
    ${runs.length > 0
      ? html`<h2>Recent runs</h2>
          <ul>
            ${runs.map((r) => html`<li><a href="/preview/scenarios/runs/${r.n}">Run ${r.n}: ${r.title}</a>${r.error ? ' (failed)' : ''}</li>`)}
          </ul>`
      : ''}
  </main>` as HtmlEscapedString;
}

export function runPage(run: RunResult): HtmlEscapedString {
  return html`<main class="pv">
    <p><a href="/preview/scenarios#${run.scenarioId}">← Scenarios</a></p>
    <h1>Run ${run.n}: ${run.title}</h1>
    <p class="muted">
      Inputs: ${Object.entries(run.input).map(([k, v]) => `${k} ${String(v)}`).join(', ')}. Started at
      ${formatWhen(run.startedAt)} on its own clock.
    </p>
    ${run.error ? html`<p class="status-failed">The run stopped: ${run.error}</p>` : ''}
    <h2>Timeline</h2>
    <p class="muted">Orange: what you did. Grey: Temporal. Green: what calvin recorded. Blue: emails.</p>
    <ol class="timeline">
      ${run.entries.map((e) => html`<li class="src-${e.source}"><time>${since(run.startedAt, e.at)}</time>${e.text}</li>`)}
    </ol>
    <h2>The pages at the end</h2>
    <p class="muted">As they looked when the run ended. They're snapshots: their buttons do nothing.</p>
    <h3>Public page</h3>
    <iframe sandbox title="Public page at the end" srcdoc="${run.pages.public}"></iframe>
    <h3>Manage page</h3>
    <iframe sandbox title="Manage page at the end" srcdoc="${run.pages.manage}"></iframe>
  </main>` as HtmlEscapedString;
}
