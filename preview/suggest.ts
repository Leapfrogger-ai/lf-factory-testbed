import { localDateTime, localOn } from '../src/domain/time.ts';
import type { SuggestPlanCall } from '../src/suggest/suggest.ts';

/** The first Saturday at least two days after `now`, as a local YYYY-MM-DD. */
export function nextSaturday(now: Temporal.Instant): string {
  for (let days = 2; ; days++) {
    const at = localOn(now, 10, days);
    if (at.toZonedDateTimeISO('America/Los_Angeles').dayOfWeek === 6) return localDateTime(at).date;
  }
}

/**
 * The test suite's canned suggestion, with its date moved to the coming Saturday. The fixture's date is fixed
 * (2026-11-14), and the app rightly refuses a suggestion in the past, so unmoved it would always show the fallback.
 */
export function previewSuggest(call: SuggestPlanCall, now: () => Temporal.Instant): SuggestPlanCall {
  return async (request, options) => {
    const response = await call(request, options);
    return {
      ...response,
      content: response.content.map((block) =>
        block.type === 'tool_use' && block.name === 'propose_plan'
          ? { ...block, input: { ...(block.input as object), date: nextSaturday(now()) } }
          : block,
      ),
    };
  };
}
