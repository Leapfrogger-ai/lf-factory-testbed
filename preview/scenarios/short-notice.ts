import { defineInputs, num, type Scenario } from './scenario.ts';

const { inputs, fields } = defineInputs({
  hoursUntil: num('Hours until the gathering', 2, 47, 5),
});

export const shortNotice: Scenario<{ hoursUntil: number }> = {
  id: 'short-notice',
  title: 'Short notice',
  summary:
    'A gathering less than a day away gets no 24-hour reminder, and the morning one is skipped when the 24-hour one went out under 6 hours before it (FR021).',
  inputs,
  fields,
  async run(ctx, input) {
    await ctx.publish({ minimum: 2, when: ctx.inHours(input.hoursUntil) });
    await ctx.commit(ctx.people(1)[0]!);
    await ctx.finish();
  },
};
