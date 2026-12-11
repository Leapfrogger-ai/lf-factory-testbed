import { localToInstant } from '../../src/domain/time.ts';
import { choice, defineInputs, type Scenario } from './scenario.ts';

const { inputs, fields } = defineInputs({
  when: choice('When the creator calls it off', ['before-it-is-on', 'after-confirmed', 'between-reminders'], 'after-confirmed'),
});

export const creatorCallsOff: Scenario<{ when: string }> = {
  id: 'creator-calls-off',
  title: 'The creator calls it off',
  summary: 'Everyone but the creator gets "Not this time", and no reminder or check-in follows.',
  inputs,
  fields,
  async run(ctx, input) {
    const when = ctx.at(4, 18);
    await ctx.publish({ minimum: input.when === 'before-it-is-on' ? 3 : 2, when });
    await ctx.commit(ctx.people(1)[0]!);
    if (input.when === 'after-confirmed') await ctx.skip(3_600_000, 'an hour later');
    if (input.when === 'between-reminders') {
      const twentyTwoBefore = localToInstant(when.date, when.time).subtract({ hours: 22 });
      await ctx.skip(twentyTwoBefore.epochMilliseconds - ctx.clock.now().epochMilliseconds, 'past the 24-hour reminder');
    }
    await ctx.callOff();
    await ctx.finish();
  },
};
