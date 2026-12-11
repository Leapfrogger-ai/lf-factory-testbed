import { expect, test } from 'vitest';
import { createOutbox } from '../../preview/outbox.ts';
import type { EmailPayload } from '../../src/email/send-email.ts';
import { fakeEmail, fixedClock } from '../support/fakes.ts';

const at = '2026-11-14T18:00:00Z';
const payload = (to: string, kind = 'confirmed'): EmailPayload => ({
  to,
  subject: `It's on: coffee at Blue Bottle`,
  text: 'See you there.',
  tags: [{ name: 'kind', value: kind }],
});

test('records a sent email with preview time, kind and plan', async () => {
  const outbox = createOutbox(fakeEmail(), fixedClock(at));
  await outbox.send(payload('a@x.test'), 'confirmed/plan-1/commit-1');
  expect(outbox.entries()).toEqual([
    {
      n: 1,
      at: Temporal.Instant.from(at),
      to: 'a@x.test',
      subject: `It's on: coffee at Blue Bottle`,
      text: 'See you there.',
      kind: 'confirmed',
      planId: 'plan-1',
      status: 'sent',
    },
  ]);
});

test('records a failed attempt and rethrows it', async () => {
  const fake = fakeEmail();
  fake.failNextTo('b@x.test');
  const outbox = createOutbox(fake, fixedClock(at));
  await expect(outbox.send(payload('b@x.test'), 'confirmed/plan-1/commit-2')).rejects.toThrow('email send failed');
  expect(outbox.entries()[0]!.status).toBe('failed');
});

test('records a rejected attempt', async () => {
  const fake = fakeEmail();
  fake.rejectTo('c@x.test');
  const outbox = createOutbox(fake, fixedClock(at));
  await expect(outbox.send(payload('c@x.test'), 'confirmed/plan-1/commit-3')).rejects.toThrow('validation_error');
  expect(outbox.entries()[0]!.status).toBe('rejected');
});

test('entries() is newest first, and clear() empties it', async () => {
  const outbox = createOutbox(fakeEmail(), fixedClock(at));
  await outbox.send(payload('a@x.test', 'manage_link'), 'manage_link/plan-1/commit-1');
  await outbox.send(payload('a@x.test', 'confirmed'), 'confirmed/plan-1/commit-1');
  expect(outbox.entries().map((e) => [e.n, e.kind])).toEqual([
    [2, 'confirmed'],
    [1, 'manage_link'],
  ]);
  outbox.clear();
  expect(outbox.entries()).toEqual([]);
});
