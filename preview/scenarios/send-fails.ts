import { choice, defineInputs, type Scenario } from './scenario.ts';

const { inputs, fields } = defineInputs({
  mode: choice("What happens to Cara's email", ['fail-once', 'reject'], 'fail-once'),
});

export const sendFails: Scenario<{ mode: string }> = {
  id: 'send-fails',
  title: 'A send fails',
  summary:
    'Cara\'s "It\'s on" email fails once (Temporal retries it and it goes out late), or her address is rejected (skipped; everyone else still gets theirs).',
  inputs,
  fields,
  async run(ctx, input) {
    const [ben, cara] = ctx.people(2);
    if (input.mode === 'reject') ctx.email.rejectTo(cara!.email);
    else ctx.email.failNextTo(cara!.email);
    ctx.note(input.mode === 'reject' ? `Cara's address will be rejected` : `Cara's next email will fail once`);
    await ctx.publish({ minimum: 3, when: ctx.at(3, 18) });
    await ctx.commit(ben!);
    await ctx.commit(cara!);
    await ctx.finish();
  },
};
