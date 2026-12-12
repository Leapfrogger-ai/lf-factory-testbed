import { expect, test } from 'vitest';
import { createOutbox } from '../../preview/outbox.ts';
import type { EmailPayload } from '../../src/email/send-email.ts';
import { fakeEmail, fixedClock } from '../support/fakes.ts';

const at = '2026-11-14T18:00:00Z';
const payload = (to: string, subject = `It's on: coffee at Blue Bottle`): EmailPayload => ({
  to,
  subject,
  text: 'See you there.',
  tags: [{ name: 'kind', value: 'confirmed' }],
});

test('records a sent email with preview time', async () => {
  const outbox = createOutbox(fakeEmail(), fixedClock(at));
  await outbox.send(payload('a@x.test'), 'confirmed/plan-1/commit-1');
  expect(outbox.entriesTo('a@x.test')).toEqual([
    { n: 1, at: Temporal.Instant.from(at), to: 'a@x.test', subject: `It's on: coffee at Blue Bottle`, text: 'See you there.', status: 'sent' },
  ]);
});

test('records a failed attempt and rethrows it', async () => {
  const fake = fakeEmail();
  fake.failNextTo('b@x.test');
  const outbox = createOutbox(fake, fixedClock(at));
  await expect(outbox.send(payload('b@x.test'), 'confirmed/plan-1/commit-2')).rejects.toThrow('email send failed');
  expect(outbox.entriesTo('b@x.test')[0]!.status).toBe('failed');
});

test('records a rejected attempt', async () => {
  const fake = fakeEmail();
  fake.rejectTo('c@x.test');
  const outbox = createOutbox(fake, fixedClock(at));
  await expect(outbox.send(payload('c@x.test'), 'confirmed/plan-1/commit-3')).rejects.toThrow('validation_error');
  expect(outbox.entriesTo('c@x.test')[0]!.status).toBe('rejected');
});

test("recipients are listed in order of their first email, with counts; each person's mail is oldest first", async () => {
  const outbox = createOutbox(fakeEmail(), fixedClock(at));
  await outbox.send(payload('ana@x.test', 'one'), 'k/p/1');
  await outbox.send(payload('mia@x.test', 'two'), 'k/p/2');
  await outbox.send(payload('ana@x.test', 'three'), 'k/p/1');
  expect(outbox.recipients()).toEqual([
    { to: 'ana@x.test', count: 2 },
    { to: 'mia@x.test', count: 1 },
  ]);
  expect(outbox.entriesTo('ana@x.test').map((e) => e.subject)).toEqual(['one', 'three']);
  expect(outbox.entriesTo('nobody@x.test')).toEqual([]);
  expect(outbox.count()).toBe(3);
});
