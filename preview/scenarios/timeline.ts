import type { OutboxEntry } from '../outbox.ts';

export type TimelineSource = 'action' | 'workflow' | 'event' | 'email';

export type TimelineEntry = { at: Temporal.Instant; source: TimelineSource; text: string; seq: number };

/** Same instant: what you did, then what Temporal did, then what Postgres recorded, then the email it sent. */
const ORDER: Record<TimelineSource, number> = { action: 0, workflow: 1, event: 2, email: 3 };

export function sortTimeline(entries: TimelineEntry[]): TimelineEntry[] {
  return [...entries].sort(
    (a, b) => Temporal.Instant.compare(a.at, b.at) || ORDER[a.source] - ORDER[b.source] || a.seq - b.seq,
  );
}

type EventRow = { type: string; data: unknown; name: string | null };

/** One `events` row as a timeline line, or null for rows the outbox already shows (`email.sent`). */
export function eventText(row: EventRow): string | null {
  const data = (row.data ?? {}) as Record<string, unknown>;
  const who = row.name ?? 'Someone';
  switch (row.type) {
    case 'plan.published':
      return 'Plan published';
    case 'commit.added':
      return `${who} ${data.change === 'rejoined' ? 'came back' : data.change === 'repeat' ? 'committed again' : 'committed'} (${data.activeCount} in)`;
    case 'commit.withdrawn':
      return `${who} withdrew (${data.activeCount} in)`;
    case 'plan.confirmed':
      return `Plan confirmed: it's on (${data.activeCount} in)`;
    case 'plan.called_off':
      return data.reason === 'deadline' ? 'Called off: missed its minimum at the deadline' : 'Called off by the creator';
    case 'check_in.answered':
      return `Check-in answered: ${data.question} = ${data.answer ? 'yes' : 'no'}`;
    case 'email.sent':
      return null;
    default:
      return row.type;
  }
}

export function emailText(entry: OutboxEntry): string {
  const base = `Email ${entry.kind} to ${entry.to}`;
  if (entry.status === 'failed') return `${base} — failed (Temporal will retry)`;
  if (entry.status === 'rejected') return `${base} — rejected (not retried)`;
  return base;
}

type Long = { toString(): string } | number | string | null | undefined;
type Payload = { data?: Uint8Array | null };
type HistoryEvent = {
  eventId?: Long;
  eventTime?: { seconds?: Long; nanos?: number | null } | null;
  workflowExecutionStartedEventAttributes?: unknown;
  workflowExecutionCompletedEventAttributes?: unknown;
  workflowExecutionFailedEventAttributes?: { failure?: { message?: string | null } | null } | null;
  timerStartedEventAttributes?: { startToFireTimeout?: { seconds?: Long } | null } | null;
  timerFiredEventAttributes?: unknown;
  activityTaskScheduledEventAttributes?: { activityType?: { name?: string | null } | null; input?: { payloads?: Payload[] | null } | null } | null;
  activityTaskStartedEventAttributes?: { scheduledEventId?: Long; attempt?: number | null; lastFailure?: { message?: string | null } | null } | null;
  activityTaskCompletedEventAttributes?: { scheduledEventId?: Long } | null;
  activityTaskFailedEventAttributes?: { scheduledEventId?: Long; failure?: { message?: string | null } | null } | null;
  workflowExecutionSignaledEventAttributes?: { signalName?: string | null } | null;
};

const n = (value: Long) => (value === null || value === undefined ? 0 : Number(value.toString()));

function decodeArgs(payloads: Payload[] | null | undefined): unknown[] {
  return (payloads ?? []).map((p) => {
    try {
      return JSON.parse(new TextDecoder().decode(p.data ?? new Uint8Array()));
    } catch {
      return undefined;
    }
  });
}

/** The workflow's history as timeline lines (activities named with their email kind). */
export function historyEntries(events: HistoryEvent[]): { at: Temporal.Instant; text: string }[] {
  const labels = new Map<number, string>();
  const out: { at: Temporal.Instant; text: string }[] = [];
  for (const e of events) {
    const at = Temporal.Instant.fromEpochMilliseconds(n(e.eventTime?.seconds) * 1000 + Math.floor((e.eventTime?.nanos ?? 0) / 1e6));
    const push = (text: string) => out.push({ at, text });
    if (e.workflowExecutionStartedEventAttributes) push('Workflow started');
    else if (e.timerStartedEventAttributes) {
      const hours = n(e.timerStartedEventAttributes.startToFireTimeout?.seconds) / 3600;
      push(`Timer set for ${hours >= 1 ? `${Math.round(hours * 10) / 10} h` : `${Math.round(hours * 60)} min`}`);
    } else if (e.timerFiredEventAttributes) push('Timer fired');
    else if (e.activityTaskScheduledEventAttributes) {
      const name = e.activityTaskScheduledEventAttributes.activityType?.name ?? 'activity';
      const kind = decodeArgs(e.activityTaskScheduledEventAttributes.input?.payloads)[1];
      labels.set(n(e.eventId), typeof kind === 'string' ? `${name}(${kind})` : name);
    } else if (e.activityTaskStartedEventAttributes) {
      const { attempt, lastFailure, scheduledEventId } = e.activityTaskStartedEventAttributes;
      if ((attempt ?? 1) > 1) {
        const label = labels.get(n(scheduledEventId)) ?? 'activity';
        const why = lastFailure?.message ? `: ${lastFailure.message}` : '';
        push(`${label} retried by Temporal: attempt ${attempt} (attempt ${(attempt ?? 2) - 1} failed${why})`);
      }
    } else if (e.activityTaskCompletedEventAttributes) {
      push(`${labels.get(n(e.activityTaskCompletedEventAttributes.scheduledEventId)) ?? 'activity'} done`);
    } else if (e.activityTaskFailedEventAttributes) {
      const label = labels.get(n(e.activityTaskFailedEventAttributes.scheduledEventId)) ?? 'activity';
      push(`${label} failed: ${e.activityTaskFailedEventAttributes.failure?.message ?? 'error'}`);
    } else if (e.workflowExecutionSignaledEventAttributes) {
      push(`Signal ${e.workflowExecutionSignaledEventAttributes.signalName} received`);
    } else if (e.workflowExecutionCompletedEventAttributes) push('Workflow completed');
    else if (e.workflowExecutionFailedEventAttributes) {
      push(`Workflow failed: ${e.workflowExecutionFailedEventAttributes.failure?.message ?? 'error'}`);
    }
  }
  return out;
}
