// Run by setup.sh in the verify box's Prepare, with TMPDIR set: starting Temporal's time-skipping
// test server once downloads it into TMPDIR, so the box's Verify step (no internet) can run it.
import { startTestTemporal } from '../../preview/runtime.ts';

const env = await startTestTemporal();
await env.teardown();
