import { ApplicationFailure } from '@temporalio/activity';
import type { EmailPayload, SendEmail } from '../src/email/send-email.ts';
import type { fakeEmail } from '../tests/support/fakes.ts';

export type OutboxEntry = {
  n: number;
  at: Temporal.Instant;
  to: string;
  subject: string;
  text: string;
  status: 'sent' | 'failed' | 'rejected';
};

/** Wraps the test suite's fake email so every attempt is kept, stamped in preview time, for the inbox. */
export function createOutbox(
  fake: ReturnType<typeof fakeEmail>,
  now: () => Temporal.Instant | Promise<Temporal.Instant>,
) {
  const entries: OutboxEntry[] = [];
  let count = 0;
  const send: SendEmail = async (payload: EmailPayload, idempotencyKey: string) => {
    const n = ++count;
    const entry: OutboxEntry = { n, at: await now(), to: payload.to, subject: payload.subject, text: payload.text, status: 'sent' };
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
    count: (): number => entries.length,
    /** Everyone with mail, in the order their first email went out. */
    recipients(): { to: string; count: number }[] {
      const byTo = new Map<string, number>();
      for (const e of entries) byTo.set(e.to, (byTo.get(e.to) ?? 0) + 1);
      return [...byTo].map(([to, n]) => ({ to, count: n }));
    },
    /** One person's mail, oldest first. */
    entriesTo: (to: string): OutboxEntry[] => entries.filter((e) => e.to === to),
  };
}
