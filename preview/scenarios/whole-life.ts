import { choice, defineInputs, num, type Scenario } from './scenario.ts';

const { inputs, fields } = defineInputs({
  minimum: num('Minimum', 2, 10, 3),
  committers: num('People who commit (besides the creator)', 0, 9, 2),
  daysUntil: num('Days until the gathering', 2, 14, 3),
  hour: num('Gathering hour (24h clock)', 7, 21, 18),
  happened: choice('Check-in answer: did it happen?', ['yes', 'no'], 'yes'),
});

export const wholeLife: Scenario<{ minimum: number; committers: number; daysUntil: number; hour: number; happened: string }> = {
  id: 'whole-life',
  title: "A plan's whole life in one minute",
  summary: 'Publish, commits, confirmed, "It\'s on", the reminders, the check-in and its answer. Below the minimum, it\'s called off instead.',
  inputs,
  fields,
  async run(ctx, input) {
    await ctx.publish({ minimum: input.minimum, when: ctx.at(input.daysUntil, input.hour) });
    for (const person of ctx.people(input.committers)) await ctx.commit(person);
    await ctx.finish();
    // Only a confirmed plan gets a check-in; below its minimum it was called off and there's nothing to answer.
    if ((await ctx.planState()) !== 'confirmed') return;
    await ctx.answerCheckIn('happened', input.happened === 'yes' ? 'yes' : 'no');
    if (input.happened === 'yes') await ctx.answerCheckIn('attended', 'yes');
  },
};
