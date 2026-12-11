import { Context } from '@temporalio/activity';

/** What the preview clock needs from Temporal's TestWorkflowEnvironment. */
export type TimeSource = {
  currentTimeMs(): Promise<number>;
  sleep(ms: number): Promise<void>;
};

export type PreviewClock = {
  /** Preview time: wall time plus the jumps skipped so far. It's the app's `deps.now`. */
  now(): Temporal.Instant;
  /** Fires everything due in the next `ms` on the test server, then moves `now()` with it. */
  skip(ms: number): Promise<void>;
  /** Re-reads the test server's time. */
  sync(): Promise<void>;
};

export async function createClock(source: TimeSource): Promise<PreviewClock> {
  let offsetMs = 0;
  let queue: Promise<void> = Promise.resolve();
  const sync = async () => {
    offsetMs = (await source.currentTimeMs()) - Date.now();
  };
  await sync();
  return {
    now: () => Temporal.Instant.fromEpochMilliseconds(Date.now() + offsetMs),
    sync,
    skip(ms) {
      const next = queue.then(async () => {
        await source.sleep(ms);
        await sync();
      });
      queue = next.catch(() => {});
      return next;
    },
  };
}

/**
 * Preview time that's right inside an activity too. While a skip runs, timers fire and their activities send
 * emails before the skip returns and `now()` catches up; inside an activity, Temporal's own scheduled time for the
 * attempt is the true preview time.
 */
export function activityAwareNow(fallback: () => Temporal.Instant): () => Temporal.Instant {
  return () => {
    let scheduledMs: number;
    try {
      scheduledMs = Context.current().info.currentAttemptScheduledTimestampMs;
    } catch {
      return fallback();
    }
    return Temporal.Instant.fromEpochMilliseconds(scheduledMs);
  };
}
