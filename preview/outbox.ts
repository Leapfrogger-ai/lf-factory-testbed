import { ApplicationFailure } from '@temporalio/activity';
import type { EmailPayload, SendEmail } from '../src/email/send-email.ts';
import type { fakeEmail } from '../tests/support/fakes.ts';

export type OutboxEntry = {
  n: number;
  at: Temporal.Instant;
  to: string;
  subject: string;
  text: string;
  kind: string;
  planId: string;
  status: 'sent' | 'failed' | 'rejected';
};

/** Wraps the test suite's fake email so every attempt is kept, stamped in preview time, for the outbox page. */
export function createOutbox(
  fake: ReturnType<typeof fakeEmail>,
  now: () => Temporal.Instant | Promise<Temporal.Instant>,
) {
  let entries: OutboxEntry[] = [];
  let count = 0;
  const send: SendEmail = async (payload: EmailPayload, idempotencyKey: string) => {
    const n = ++count;
    const entry: OutboxEntry = {
      n,
      at: await now(),
      to: payload.to,
      subject: payload.subject,
      text: payload.text,
      kind: payload.tags.find((tag) => tag.name === 'kind')?.value ?? 'unknown',
      // sendOnce's key is `<kind>/<planId>/<commitId>`.
      planId: idempotencyKey.split('/')[1] ?? '',
      status: 'sent',
    };
    entries.push(entry);
    entries.sort((a, b) => a.n - b.n);
    try {
      return await fake.send(payload, idempotencyKey);
    } catch (error) {
      entry.status = error instanceof ApplicationFailure && error.nonRetryable ? 'rejected' : 'failed';
      throw error;
    }
  };
  return {
    send,
    entries: (): OutboxEntry[] => [...entries].reverse(),
    clear(): void {
      entries = [];
    },
  };
}
