import { Hono, type Context } from 'hono';
import { loadCheckInPlan, recordCheckInAnswer, type CheckInQuestion } from '../../domain/plans.ts';
import { isToken } from '../../domain/tokens.ts';
import type { AppDeps } from '../app.ts';
import { checkInConfirmPage, checkInPage } from '../views/check-in-page.ts';
import { layout } from '../views/layout.ts';
import { notFoundPage } from '../views/not-found-page.ts';

const isQuestion = (value: string): value is CheckInQuestion => value === 'happened' || value === 'attended';

export function checkInRoutes(deps: AppDeps): Hono {
  const routes = new Hono();

  const notFound = (c: Context) => c.html(layout('Plan not found', notFoundPage(), { noindex: true }), 404);

  const parse = (c: Context) => {
    const { token, question, answer } = c.req.param();
    if (!isToken(token) || !isQuestion(question) || (answer !== 'yes' && answer !== 'no')) return null;
    return { token, question, answer: answer === 'yes' };
  };

  // Opening the link records nothing: mail scanners and link previews open every link in an email.
  routes.get('/c/:token/:question/:answer', async (c) => {
    const link = parse(c);
    const plan = link ? await loadCheckInPlan(deps.db, link.token) : null;
    if (!link || !plan) return notFound(c);
    return c.html(layout('Check-in', checkInConfirmPage({ ...link, plan }), { noindex: true }));
  });

  routes.post('/c/:token/:question/:answer', async (c) => {
    const link = parse(c);
    if (!link) return notFound(c);
    const result = await recordCheckInAnswer(deps, link.token, link.question, link.answer);
    if (result.outcome === 'not_found') return notFound(c);
    const next = result.otherAnswered ? null : result.other;
    const page = checkInPage({ ...link, next, plan: result.plan });
    return c.html(layout('Thanks', page, { noindex: true }));
  });

  return routes;
}
