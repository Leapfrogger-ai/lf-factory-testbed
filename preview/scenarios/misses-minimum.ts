import { defineInputs, num, type Scenario } from './scenario.ts';

const { inputs, fields } = defineInputs({
  minimum: num('Minimum', 2, 10, 4),
  committers: num('People who commit (besides the creator)', 0, 9, 1),
});

export const missesMinimum: Scenario<{ minimum: number; committers: number }> = {
  id: 'misses-minimum',
  title: 'It misses its minimum',
  summary: 'Not enough people commit before the deadline: the plan is called off and everyone gets "Not this time".',
  inputs,
  fields,
  async run(ctx, input) {
    await ctx.publish({ minimum: input.minimum, when: ctx.at(4, 18) });
    for (const person of ctx.people(input.committers)) await ctx.commit(person);
    await ctx.finish();
  },
};
