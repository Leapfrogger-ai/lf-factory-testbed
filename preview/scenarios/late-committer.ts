import { defineInputs, num, type Scenario } from './scenario.ts';

const { inputs, fields } = defineInputs({
  hoursAfter: num('Hours after it is on that the late committer arrives', 1, 70, 6),
});

export const lateCommitter: Scenario<{ hoursAfter: number }> = {
  id: 'late-committer',
  title: 'A late committer',
  summary: 'Someone commits after the plan is on: they get "It\'s on" straight away, then each reminder in order.',
  inputs,
  fields,
  async run(ctx, input) {
    await ctx.publish({ minimum: 2, when: ctx.at(4, 18) });
    await ctx.commit(ctx.people(1)[0]!);
    await ctx.skip(input.hoursAfter * 3_600_000, `${input.hoursAfter} hours later`);
    await ctx.commit({ name: 'Lee', email: 'late@example.test' });
    await ctx.finish();
  },
};
