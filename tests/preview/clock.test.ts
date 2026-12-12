import { expect, test } from 'vitest';
import { createClock, type TimeSource } from '../../preview/clock.ts';

const HOUR = 3_600_000;

function fakeSource(startMs: number) {
  let time = startMs;
  const sleeps: { ms: number; startedAt: number; endedAt?: number }[] = [];
  let order = 0;
  const source: TimeSource = {
    currentTimeMs: async () => time,
    sleep: async (ms) => {
      const entry: { ms: number; startedAt: number; endedAt?: number } = { ms, startedAt: order++ };
      sleeps.push(entry);
      await new Promise((resolve) => setTimeout(resolve, 5));
      time += ms;
      entry.endedAt = order++;
    },
  };
  return { source, sleeps };
}

test("now() starts at the source's time", async () => {
  const start = Date.now() + 5 * 86_400_000;
  const clock = await createClock(fakeSource(start).source);
  expect(Math.abs(clock.now().epochMilliseconds - start)).toBeLessThan(50);
});

test('skip(3_600_000) moves now() by an hour and calls sleep once with 3_600_000', async () => {
  const { source, sleeps } = fakeSource(Date.now());
  const clock = await createClock(source);
  const before = clock.now().epochMilliseconds;
  await clock.skip(HOUR);
  expect(sleeps.map((s) => s.ms)).toEqual([HOUR]);
  expect(Math.abs(clock.now().epochMilliseconds - before - HOUR)).toBeLessThan(50);
});

test('skipUntil tapped twice for the same moment moves time there once', async () => {
  const start = Date.now();
  const { source, sleeps } = fakeSource(start);
  const clock = await createClock(source);
  const target = Temporal.Instant.fromEpochMilliseconds(start + HOUR);
  await Promise.all([clock.skipUntil(target), clock.skipUntil(target)]);
  expect(sleeps.map((s) => s.ms)).toEqual([HOUR]);
  expect(Math.abs(clock.now().epochMilliseconds - (start + HOUR))).toBeLessThan(50);
});

test('skipUntil a moment already passed does nothing', async () => {
  const start = Date.now();
  const { source, sleeps } = fakeSource(start);
  const clock = await createClock(source);
  await clock.skipUntil(Temporal.Instant.fromEpochMilliseconds(start - 1000));
  expect(sleeps).toEqual([]);
});

test('two skips at once run one after the other', async () => {
  const { source, sleeps } = fakeSource(Date.now());
  const clock = await createClock(source);
  await Promise.all([clock.skip(HOUR), clock.skip(2 * HOUR)]);
  expect(sleeps).toHaveLength(2);
  expect(sleeps[1]!.startedAt).toBeGreaterThan(sleeps[0]!.endedAt!);
});
