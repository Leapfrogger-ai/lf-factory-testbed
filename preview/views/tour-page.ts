import { html } from 'hono/html';
import type { HtmlEscapedString } from 'hono/utils/html';
import { formatWhen } from '../../src/domain/time.ts';
import type { SeededPlan } from '../runtime.ts';
import type { Scenario } from '../scenarios/scenario.ts';

/** What the preview can't show on fakes; also the PR's list. */
export const NOT_SHOWN = [
  html`<strong>Real suggestions.</strong> There's one canned suggestion (Highwire Coffee Roasters, moved to the coming Saturday), so "Suggest another" returns the same card. Sonnet's real venues, latency and web search aren't shown.`,
  html`<strong>Real email.</strong> Delivery, spam folders and the look in Gmail or iOS Mail aren't shown. The outbox shows exactly the text calvin sends.`,
  html`<strong>Temporal Cloud and deploys.</strong> Here the workflows run on Temporal's in-process test server. Deploys, worker versioning and Railway aren't shown.`,
  html`<strong>Rate limits by visitor.</strong> In production they key on Railway's <code>X-Real-IP</code>; here they key on your phone's address on the LAN.`,
  html`<strong>A few timestamps.</strong> Some database writes stamp the time with Postgres <code>now()</code> instead of the app's clock (a deadline call-off's time, a check-in answer's time, an email's sent time, every event's time). In the preview they read real time, not preview time. Nothing on the screens shows them; the metrics page does.`,
];

function planLinks(plan: SeededPlan | undefined, extra?: HtmlEscapedString) {
  if (!plan) return '';
  return html`<li>
    <strong>${plan.title}</strong><br />
    <a href="/p/${plan.publicToken}">Public page</a> · <a href="/m/${plan.manageToken}">Manage page</a> ·
    <a href="/preview/outbox?plan=${plan.planId}">Its emails</a>${extra ? html` · ${extra}` : ''}
  </li>`;
}

export function tourPage({
  seeded,
  scenarios,
  now,
  startUrl,
}: {
  seeded: SeededPlan[];
  scenarios: Pick<Scenario, 'id' | 'title'>[];
  now: Temporal.Instant;
  startUrl: string;
}): HtmlEscapedString {
  const p = (key: string) => seeded.find((plan) => plan.key === key);
  const withdrawLink = (key: string, name: string, label: string) => {
    const token = p(key)?.withdrawTokens[name];
    return (token ? html`<a href="/w/${token}">${label}</a>` : html``) as HtmlEscapedString;
  };
  const checkIn = (key: string) => {
    const plan = p(key);
    return (plan
      ? html`check-in links: <a href="/c/${plan.checkInToken}/happened/yes">It happened</a>,
          <a href="/c/${plan.checkInToken}/happened/no">It didn't</a>`
      : html``) as HtmlEscapedString;
  };
  return html`<main class="pv">
    <h1>calvin, on fakes</h1>
    <p>
      This is the real calvin: every screen, email and timer from Epics 1–5, running on this machine with fake email,
      a canned suggestion and Temporal's test server. Nothing here reaches a real person or costs anything. Preview
      time is now <strong>${formatWhen(now)}</strong>; the bar on top skips it forward, and every timer that falls due
      fires for real.
    </p>
    <p class="muted">
      Open the preview only at <strong>${startUrl}</strong>. A form sent from another address is refused (that's
      calvin's CSRF check).
    </p>

    <h2>Publish</h2>
    <p>A creator asks for a suggestion, adjusts it, and publishes a plan with a minimum and a decide-by time.</p>
    <ul>
      <li><a href="/">Suggest a plan</a>: pick a city and press Suggest for the canned card, or press Publish with fields empty to see the errors.</li>
      <li>
        <form method="post" action="/preview/switches"><button name="suggestFails" value="1">Make the next suggestion fail</button></form>
        then suggest again to see the fallback card.
      </li>
      ${p('open-alone') ? html`<li><a href="/m/${p('open-alone')!.manageToken}/published">The "ready to share" page</a> after publishing.</li>` : ''}
      <li>Publish four plans within an hour to see the rate limit; "+1 hour" in the bar clears it.</li>
      ${p('called-off-early') ? html`<li><a href="/m/${p('called-off-early')!.manageToken}/new">Start a new plan from an old one</a>.</li>` : ''}
    </ul>

    <h2>Commit</h2>
    <p>Friends open the public link and commit. At the minimum the plan is on.</p>
    <ul>
      ${planLinks(p('open-alone'))}
      ${planLinks(p('open-one-short'))}
      ${planLinks(p('open-withdrawn'), withdrawLink('open-withdrawn', 'Cara Lin', "Cara's withdraw page (she can come back)"))}
      ${planLinks(p('on-early'), withdrawLink('on-early', 'Ben Okafor', "Ben's withdraw page"))}
      ${p('missed-minimum') ? html`<li><a href="/p/${p('missed-minimum')!.publicToken}?notice=closed">A commit that arrived too late</a></li>` : ''}
      <li><a href="/p/not-a-token">A link that doesn't exist</a></li>
    </ul>

    <h2>Emails</h2>
    <p>Every email calvin sent is in the <a href="/preview/outbox">outbox</a>: manage links, "It's on", reminders, "Not this time" and check-ins.</p>
    <ul>
      ${planLinks(p('rejected-email'))}
    </ul>
    <form method="post" action="/preview/switches" class="inputs">
      <label>Make the next email to this address fail once (Temporal retries it): <input type="email" name="failOnce" /></label>
      <label>Reject every email to this address: <input type="email" name="reject" /></label>
      <button>Apply</button>
    </form>

    <h2>Reminders</h2>
    <p>Once a plan is on, everyone gets a reminder the day before and, for a gathering after 10 a.m., one that morning.</p>
    <ul>
      ${planLinks(p('on-24h-sent'))}
      ${planLinks(p('on-morning-sent'))}
      ${planLinks(p('happening-now'))}
    </ul>

    <h2>Check-in</h2>
    <p>The morning after, the creator is asked whether it happened, and whether they went.</p>
    <ul>
      ${planLinks(p('check-in-waiting'), checkIn('check-in-waiting'))}
      ${planLinks(p('check-in-happened'))}
      ${planLinks(p('check-in-did-not-happen'))}
    </ul>

    <h2>Call-off</h2>
    <p>A plan below its minimum at the deadline is called off, and the creator can call one off until it starts.</p>
    <ul>
      ${planLinks(p('missed-minimum'), withdrawLink('missed-minimum', 'Ben Okafor', "Ben's withdraw page"))}
      ${planLinks(p('called-off-early'))}
      ${planLinks(p('called-off-after-on'))}
      ${planLinks(p('too-late'))}
      ${planLinks(p('from-old'))}
    </ul>

    <h2>Trial metrics</h2>
    <p><a href="/preview/metrics">The operator's trial queries</a>, run over these plans.</p>

    <h2>Scenarios</h2>
    <p>Behaviour with no screen, run in about a minute with inputs you pick, each with a timeline: <a href="/preview/scenarios">all scenarios</a>.</p>
    <ul>
      ${scenarios.map((s) => html`<li><a href="/preview/scenarios#${s.id}">${s.title}</a></li>`)}
    </ul>

    <h2>Start over</h2>
    <form method="post" action="/preview/reset"><button>Reset the preview</button></form>
    <p class="muted">Deletes everything here and seeds the plans again at the current time.</p>

    <h2>Not shown on fakes</h2>
    <ul>
      ${NOT_SHOWN.map((item) => html`<li>${item}</li>`)}
    </ul>
  </main>` as HtmlEscapedString;
}
