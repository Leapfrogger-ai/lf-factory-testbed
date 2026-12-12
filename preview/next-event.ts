import { inArray } from 'drizzle-orm';
import type { Db } from '../src/db/client.ts';
import { plans } from '../src/db/schema.ts';
import { computeSchedule } from '../src/domain/plan-rules.ts';

export type NextEvent = { at: Temporal.Instant; label: string };

/**
 * The next thing calvin will do on its own, named for the operator: an open plan's deadline, or a confirmed plan's
 * reminders and check-in. Null when nothing is ahead.
 */
export async function nextEvent(db: Db, now: Temporal.Instant): Promise<NextEvent | null> {
  const rows = await db
    .select({ state: plans.state, format: plans.format, venue: plans.venue, gatheringAt: plans.gatheringAt, deadlineAt: plans.commitDeadlineAt })
    .from(plans)
    .where(inArray(plans.state, ['open', 'confirmed']));
  let next: NextEvent | null = null;
  for (const row of rows) {
    const s = computeSchedule(row.gatheringAt.toTemporalInstant(), row.deadlineAt.toTemporalInstant());
    const what = `${row.format} at ${row.venue}`;
    const candidates: [string | null, string][] =
      row.state === 'open'
        ? [[s.deadlineAt, 'Deadline']]
        : [
            [s.reminder24At, 'Day-before reminder'],
            [s.reminderMorningAt, 'Morning reminder'],
            [s.checkInAt, 'Check-in'],
          ];
    for (const [iso, kind] of candidates) {
      if (iso === null) continue;
      const at = Temporal.Instant.from(iso);
      if (Temporal.Instant.compare(at, now) <= 0) continue;
      if (next === null || Temporal.Instant.compare(at, next.at) < 0) next = { at, label: `${kind}: ${what}` };
    }
  }
  return next;
}
