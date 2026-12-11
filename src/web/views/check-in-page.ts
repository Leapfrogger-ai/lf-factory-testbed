import { brand } from './layout.ts';
import { html } from 'hono/html';
import type { HtmlEscapedString } from 'hono/utils/html';
import type { CheckInPlan, CheckInQuestion } from '../../domain/plans.ts';
import { formatWhen } from '../../domain/time.ts';
import { capitalise } from './public-plan-page.ts';

const thanks: Record<CheckInQuestion, { yes: string; no: string }> = {
  happened: { yes: 'Thanks! Got it: it happened.', no: "Thanks! Got it: it didn't happen." },
  attended: { yes: 'Thanks! Got it: you were there.', no: "Thanks! Got it: you weren't there." },
};

const heading: Record<CheckInQuestion, string> = {
  happened: 'Did it happen?',
  attended: 'Were you there?',
};

const context = (plan: CheckInPlan) => html`<div class="context">
      <p class="kind">${capitalise(plan.format)} at ${plan.venue}</p>
      <p class="when">${formatWhen(plan.gatheringAt)}</p>
    </div>`;

// Answers are recorded only by these buttons (a POST), never by opening a link:
// mail scanners and link previews open every link in an email.
const answerButtons = (token: string, question: CheckInQuestion, primary: boolean) => {
  const button = (answer: boolean) => html`<form method="post" action="/c/${token}/${question}/${answer ? 'yes' : 'no'}">
        <button type="submit" class="btn ${answer === primary ? 'btn-primary' : 'btn-secondary'}">${answer ? 'Yes' : 'No'}</button>
      </form>`;
  return html`<div class="answers">
      ${button(true)}
      ${button(false)}
    </div>`;
};

/** What opening an email link shows: the question, with the answer the link carried as the primary button. */
export function checkInConfirmPage({
  token,
  question,
  answer,
  plan,
}: {
  token: string;
  question: CheckInQuestion;
  answer: boolean;
  plan: CheckInPlan;
}): HtmlEscapedString {
  return html`<main>
    ${brand}
    ${context(plan)}
    <h1>${heading[question]}</h1>
    ${answerButtons(token, question, answer)}
  </main>` as HtmlEscapedString;
}

export function checkInPage({
  token,
  question,
  answer,
  next,
  plan,
}: {
  token: string;
  question: CheckInQuestion;
  answer: boolean;
  next: CheckInQuestion | null;
  plan: CheckInPlan;
}): HtmlEscapedString {
  const followUp = next
    ? html`<h2>${heading[next]}</h2>
    ${answerButtons(token, next, true)}`
    : html`<p class="meta">Tapped the wrong one? Use the links in the email again; the last tap counts.</p>
      <a class="quiet" href="/">Suggest another plan</a>`;
  return html`<main>
    ${brand}
    ${context(plan)}
    <h1>${thanks[question][answer ? 'yes' : 'no']}</h1>
    ${followUp}
  </main>` as HtmlEscapedString;
}
