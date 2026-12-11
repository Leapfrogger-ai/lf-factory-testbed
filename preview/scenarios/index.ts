import { creatorCallsOff } from './creator-calls-off.ts';
import { lateCommitter } from './late-committer.ts';
import { lostCallOff } from './lost-call-off.ts';
import { missesMinimum } from './misses-minimum.ts';
import type { Scenario } from './scenario.ts';
import { sendFails } from './send-fails.ts';
import { shortNotice } from './short-notice.ts';
import { wholeLife } from './whole-life.ts';

/** Every scenario, in the order the scenarios page lists them. */
export const scenarios: Scenario<any>[] = [
  wholeLife,
  missesMinimum,
  creatorCallsOff,
  lateCommitter,
  sendFails,
  lostCallOff,
  shortNotice,
];
