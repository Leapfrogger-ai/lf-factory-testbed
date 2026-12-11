import { describe, expect, it } from 'vitest';
import type { CheckInQuestion } from '../../domain/plans.ts';
import { checkInConfirmPage, checkInPage } from './check-in-page.ts';

const TOKEN = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQ';

const plan = {
  format: 'coffee',
  venue: 'Blue Bottle',
  gatheringAt: Temporal.Instant.from('2026-11-14T18:00:00Z'),
};

const render = (
  question: CheckInQuestion,
  answer: boolean,
  next: CheckInQuestion | null,
  planOverride = plan,
) =>
  String(checkInPage({ token: TOKEN, question, answer, next, plan: planOverride })).replaceAll(
    '&#39;',
    "'",
  );

describe('checkInPage thank-you copy', () => {
  it.each([
    ['happened', true, 'Thanks! Got it: it happened.'],
    ['happened', false, "Thanks! Got it: it didn't happen."],
    ['attended', true, 'Thanks! Got it: you were there.'],
    ['attended', false, "Thanks! Got it: you weren't there."],
  ] as const)('%s / %s says the exact copy and offers nothing more', (question, answer, copy) => {
    const out = render(question, answer, null);
    expect(out).toContain(copy);
    expect(out).not.toContain('Did it happen?');
    expect(out).not.toContain('Were you there?');
    expect(out).not.toContain('href="/c/');
    expect(out).not.toContain('action="/c/');
  });

  it('offers the other question with Yes and No buttons that record it in one tap', () => {
    const afterHappened = render('happened', true, 'attended');
    expect(afterHappened).toContain('Were you there?');
    expect(afterHappened).toContain(`<form method="post" action="/c/${TOKEN}/attended/yes">`);
    expect(afterHappened).toContain(`<form method="post" action="/c/${TOKEN}/attended/no">`);
    expect(afterHappened).not.toContain('href="/c/');

    const afterAttended = render('attended', true, 'happened');
    expect(afterAttended).toContain('Did it happen?');
    expect(afterAttended).toContain(`<form method="post" action="/c/${TOKEN}/happened/yes">`);
    expect(afterAttended).toContain(`<form method="post" action="/c/${TOKEN}/happened/no">`);
  });

  it('opens with the plan block before the heading', () => {
    const out = render('happened', true, 'attended');
    expect(out).toContain('<p class="kind">Coffee at Blue Bottle</p>');
    expect(out).toContain('<p class="when">Sat 14 Nov · 10:00 AM</p>');
    expect(out.indexOf('class="context"')).toBeLessThan(out.indexOf('<h1>'));
  });

  it('escapes the venue', () => {
    const out = render('happened', true, null, { ...plan, venue: '<b>x</b>' });
    expect(out).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(out).not.toContain('<b>x</b>');
  });

  it('puts Yes primary and No secondary inside .answers', () => {
    const out = render('happened', true, 'attended');
    expect(out).toMatch(
      new RegExp(
        `class="answers">\\s*<form method="post" action="/c/${TOKEN}/attended/yes">\\s*<button type="submit" class="btn btn-primary">Yes</button>\\s*</form>\\s*<form method="post" action="/c/${TOKEN}/attended/no">\\s*<button type="submit" class="btn btn-secondary">No</button>\\s*</form>`,
      ),
    );
  });

  it('still asks "Were you there?" after "it didn\'t happen"', () => {
    const out = render('happened', false, 'attended');
    expect(out).toContain("Thanks! Got it: it didn't happen.");
    expect(out).toContain('Were you there?');
    expect(out).toContain(`action="/c/${TOKEN}/attended/yes"`);
    expect(out).toContain(`action="/c/${TOKEN}/attended/no"`);
  });

  it('finished page has the wrong-tap line, a quiet Suggest another plan link and no answer links', () => {
    const out = render('attended', true, null);
    expect(out).toContain(
      '<p class="meta">Tapped the wrong one? Use the links in the email again; the last tap counts.</p>',
    );
    expect(out).toContain('<a class="quiet" href="/">Suggest another plan</a>');
    expect(out).not.toContain('btn-primary');
    expect(out).not.toContain('btn-secondary');
    expect(out).not.toContain('href="/c/');
    expect(out).not.toContain('action="/c/');
  });
});

describe('checkInConfirmPage (what opening the email link shows)', () => {
  const confirm = (question: CheckInQuestion, answer: boolean) =>
    String(checkInConfirmPage({ token: TOKEN, question, answer, plan })).replaceAll('&#39;', "'");

  it.each([
    ['happened', 'Did it happen?'],
    ['attended', 'Were you there?'],
  ] as const)('asks %s and thanks nobody yet', (question, heading) => {
    const out = confirm(question, true);
    expect(out).toContain(`<h1>${heading}</h1>`);
    expect(out).not.toContain('Thanks');
  });

  it('opens with the plan block before the question', () => {
    const out = confirm('happened', true);
    expect(out).toContain('<p class="kind">Coffee at Blue Bottle</p>');
    expect(out.indexOf('class="context"')).toBeLessThan(out.indexOf('<h1>'));
  });

  it('weights the answer the link carried: primary, the other secondary, Yes before No', () => {
    const yes = confirm('happened', true);
    expect(yes).toMatch(
      new RegExp(
        `class="answers">\\s*<form method="post" action="/c/${TOKEN}/happened/yes">\\s*<button type="submit" class="btn btn-primary">Yes</button>\\s*</form>\\s*<form method="post" action="/c/${TOKEN}/happened/no">\\s*<button type="submit" class="btn btn-secondary">No</button>`,
      ),
    );
    const no = confirm('happened', false);
    expect(no).toContain('class="btn btn-secondary">Yes</button>');
    expect(no).toContain('class="btn btn-primary">No</button>');
  });
});
