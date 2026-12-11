import { eq } from 'drizzle-orm';
import { commits, plans } from '../src/db/schema.ts';
import { localDateTime, localOn } from '../src/domain/time.ts';
import type { Runtime, SeededPlan } from './runtime.ts';

type Person = { name: string; email: string };

const ANA: Person = { name: 'Ana Reyes', email: 'ana@example.test' };
const BEN: Person = { name: 'Ben Okafor', email: 'ben@example.test' };
const CARA: Person = { name: 'Cara Lin', email: 'cara@example.test' };
const DEV: Person = { name: 'Dev Patel', email: 'dev@example.test' };
const ELI: Person = { name: 'Eli Moreno', email: 'eli@example.test' };
/** Every email to this address is rejected (the fake's rejectTo), as a bad address would be. */
export const REJECTED: Person = { name: 'Rae Bounce', email: 'rae.bounce@example.test' };

/** One plan to seed: when it gathers and decides (days after the seed starts, local hour), who's in, and what then. */
type Spec = {
  key: string;
  epic: SeededPlan['epic'];
  title: string;
  venue: string;
  format: string;
  minimum: number;
  gathering: [days: number, hour: number];
  deadline: [days: number, hour: number];
  committers: Person[];
  withdraw?: Person[];
  callOffAtStart?: boolean;
  callOffAtEnd?: boolean;
  checkIn?: { happened: 'yes' | 'no'; attended?: 'yes' | 'no' };
  from?: string;
  display: string;
};

// The seed starts at T0 (now) and ends at noon local three days later (Tf); each plan is where its row says at Tf.
const SPECS: Spec[] = [
  { key: 'open-alone', epic: 2, title: 'Open, just the creator (1 of 3)', venue: 'Lakeshore Coffee', format: 'coffee', minimum: 3, gathering: [7, 18], deadline: [6, 12], committers: [], display: 'needs_more' },
  { key: 'open-one-short', epic: 2, title: 'Open, one short (2 of 3)', venue: 'Grand Lake Tacos', format: 'tacos', minimum: 3, gathering: [7, 19], deadline: [6, 12], committers: [BEN], display: 'needs_more' },
  { key: 'open-withdrawn', epic: 5, title: 'Someone withdrew, and can come back', venue: 'Temescal Noodle Bar', format: 'dinner', minimum: 4, gathering: [7, 18], deadline: [6, 12], committers: [BEN, CARA], withdraw: [CARA], display: 'needs_more' },
  { key: 'on-early', epic: 2, title: "It's on, no reminders yet", venue: 'Rockridge Bowl', format: 'bowling', minimum: 2, gathering: [6, 18], deadline: [4, 12], committers: [BEN, CARA], display: 'on' },
  { key: 'on-24h-sent', epic: 3, title: 'The 24-hour reminder went out', venue: 'Fernwood Breakfast Club', format: 'breakfast', minimum: 2, gathering: [4, 8], deadline: [2, 12], committers: [BEN], display: 'on' },
  { key: 'on-morning-sent', epic: 3, title: 'Both reminders went out', venue: 'Piedmont Park Picnic', format: 'picnic', minimum: 2, gathering: [3, 14], deadline: [1, 12], committers: [BEN, DEV], display: 'on' },
  { key: 'happening-now', epic: 3, title: 'Happening now', venue: 'Jack London Brunch House', format: 'brunch', minimum: 2, gathering: [3, 11], deadline: [1, 12], committers: [CARA], display: 'happening_now' },
  { key: 'check-in-waiting', epic: 4, title: 'Gathered; check-in sent, not answered', venue: 'Mountain View Pizza', format: 'pizza', minimum: 2, gathering: [1, 18], deadline: [1, 8], committers: [BEN, ELI], display: 'was_on' },
  { key: 'check-in-happened', epic: 4, title: 'Check-in answered: it happened, and the creator went', venue: 'Uptown Board Game Cafe', format: 'board games', minimum: 2, gathering: [1, 19], deadline: [1, 8], committers: [DEV], checkIn: { happened: 'yes', attended: 'yes' }, display: 'was_on' },
  { key: 'check-in-did-not-happen', epic: 4, title: "Check-in answered: it didn't happen", venue: 'Lake Merritt Walk', format: 'walk', minimum: 2, gathering: [2, 9], deadline: [1, 12], committers: [ELI], checkIn: { happened: 'no' }, display: 'was_on' },
  { key: 'missed-minimum', epic: 3, title: 'Called off at the deadline: missed the minimum', venue: 'Dimond Climbing Gym', format: 'climbing', minimum: 4, gathering: [5, 18], deadline: [2, 12], committers: [BEN], display: 'not_this_time' },
  { key: 'called-off-early', epic: 5, title: 'The creator called it off before it was on', venue: 'Montclair Wine Bar', format: 'drinks', minimum: 3, gathering: [6, 18], deadline: [5, 12], committers: [BEN], callOffAtStart: true, display: 'not_this_time' },
  { key: 'called-off-after-on', epic: 3, title: "The creator called it off after it was on", venue: 'Oakland Museum Night', format: 'museum', minimum: 2, gathering: [5, 18], deadline: [2, 12], committers: [CARA, DEV], callOffAtEnd: true, display: 'not_this_time' },
  { key: 'too-late', epic: 3, title: 'Too late to call off: it has started', venue: 'Chinatown Dim Sum', format: 'dim sum', minimum: 2, gathering: [3, 10], deadline: [1, 12], committers: [BEN], display: 'happening_now' },
  { key: 'rejected-email', epic: 4, title: "One committer's email bounced; the others still went out", venue: 'Laurel Ramen', format: 'ramen', minimum: 2, gathering: [6, 19], deadline: [4, 12], committers: [REJECTED, BEN, ELI], display: 'on' },
  { key: 'from-old', epic: 3, title: 'Started again from the called-off plan', venue: 'Montclair Wine Bar (again)', format: 'drinks', minimum: 3, gathering: [8, 18], deadline: [7, 12], committers: [], from: 'called-off-early', display: 'needs_more' },
];

const form = (data: Record<string, string>) => ({
  method: 'POST',
  headers: { 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams(data).toString(),
});

/** Waits until no email attempt has been made for a moment, so timers fired by a skip have finished sending. */
async function settle(rt: Pick<Runtime, 'outbox'>): Promise<void> {
  let last = -1;
  for (let i = 0; i < 100; i++) {
    const count = rt.outbox.entries().length;
    if (count === last) return;
    last = count;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
}

/** Puts a plan in every Epic 1–5 state, through the real routes and the real workflow on a skipped clock. */
export async function seed(rt: Runtime): Promise<SeededPlan[]> {
  const t0 = rt.clock.now();
  const at = ([days, hour]: [number, number]) => localDateTime(localOn(t0, hour, days));
  const send = async (path: string, init: RequestInit, ip?: string) => {
    const request = new Request(`${rt.baseUrl}${path}`, init);
    if (ip) request.headers.set('X-Real-IP', ip);
    const res = await rt.fetch(request);
    if (res.status >= 400) throw new Error(`seed: ${init.method ?? 'GET'} ${path.split('/')[1]} answered ${res.status}`);
    return res;
  };

  rt.fakes.email.rejectTo(REJECTED.email);
  const seeded: SeededPlan[] = [];
  for (const [i, spec] of SPECS.entries()) {
    const gathering = at(spec.gathering);
    const deadline = at(spec.deadline);
    const fromToken = spec.from ? seeded.find((p) => p.key === spec.from)!.manageToken : undefined;
    await send(
      '/plans',
      form({
        city: 'Oakland',
        area: 'Rockridge',
        timeWindow: 'this week',
        format: spec.format,
        venue: spec.venue,
        date: gathering.date,
        time: gathering.time,
        minimum: String(spec.minimum),
        deadlineDate: deadline.date,
        deadlineTime: deadline.time,
        name: ANA.name,
        email: ANA.email,
        ...(fromToken ? { fromManageToken: fromToken } : {}),
      }),
      `10.0.1.${i + 1}`,
    );
    const [row] = await rt.db.select().from(plans).where(eq(plans.venue, spec.venue));
    if (!row) throw new Error(`seed: ${spec.key} was not published`);
    for (const person of spec.committers) await send(`/p/${row.publicToken}/commit`, form(person));
    const people = await rt.db.select().from(commits).where(eq(commits.planId, row.id));
    const withdrawTokens = Object.fromEntries(people.filter((c) => !c.isCreator).map((c) => [c.name, c.withdrawToken]));
    for (const person of spec.withdraw ?? []) await send(`/w/${withdrawTokens[person.name]}`, form({}));
    if (spec.callOffAtStart) await send(`/m/${row.manageToken}/call-off`, form({}));
    seeded.push({
      key: spec.key,
      epic: spec.epic,
      title: spec.title,
      venue: spec.venue,
      planId: row.id,
      publicToken: row.publicToken,
      manageToken: row.manageToken,
      checkInToken: row.checkInToken,
      withdrawTokens,
      expect: { display: spec.display },
    });
  }
  await settle(rt);

  const tf = localOn(t0, 12, 3);
  await rt.clock.skip(tf.epochMilliseconds - rt.clock.now().epochMilliseconds);
  await settle(rt);

  for (const spec of SPECS) {
    const plan = seeded.find((p) => p.key === spec.key)!;
    if (spec.checkIn) {
      await send(`/c/${plan.checkInToken}/happened/${spec.checkIn.happened}`, { method: 'GET' });
      if (spec.checkIn.attended) await send(`/c/${plan.checkInToken}/attended/${spec.checkIn.attended}`, { method: 'GET' });
    }
    if (spec.callOffAtEnd) await send(`/m/${plan.manageToken}/call-off`, form({}));
  }
  await settle(rt);
  return seeded;
}
