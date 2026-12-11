import { defineInputs, num, type Scenario } from './scenario.ts';

const { inputs, fields } = defineInputs({
  hoursAfter: num('Hours after it is on that the creator calls it off', 1, 70, 2),
});

export const lostCallOff: Scenario<{ hoursAfter: number }> = {
  id: 'lost-call-off',
  title: 'A lost call-off signal',
  summary:
    'The creator calls the plan off, but the signal never reaches its workflow. At its next timer the workflow reads the database and still sends "Not this time" (story 4.4).',
  inputs,
  fields,
  async run(ctx, input) {
    await ctx.publish({ minimum: 2, when: ctx.at(4, 18) });
    await ctx.commit(ctx.people(1)[0]!);
    await ctx.skip(input.hoursAfter * 3_600_000, `${input.hoursAfter} hours later`);
    await ctx.callOffWithoutSignal();
    await ctx.finish();
  },
};
