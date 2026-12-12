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
  /**
   * Moves time to `at`, measured against the test server when its turn in the queue comes, so a second tap for the
   * same moment (while the first skip runs) does nothing instead of skipping the gap twice.
   */
  skipUntil(at: Temporal.Instant): Promise<void>;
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
    skipUntil(at) {
      const next = queue.then(async () => {
        const ms = at.epochMilliseconds - (await source.currentTimeMs());
        if (ms > 0) await source.sleep(ms);
        await sync();
      });
      queue = next.catch(() => {});
      return next;
    },
  };
}

/**
 * The test server's own time, read when asked. While a skip runs, timers fire and their activities send emails
 * before the skip returns and `now()` catches up, so a send is stamped with this instead.
 */
export function serverNow(source: Pick<TimeSource, 'currentTimeMs'>): () => Promise<Temporal.Instant> {
  return async () => Temporal.Instant.fromEpochMilliseconds(await source.currentTimeMs());
}
