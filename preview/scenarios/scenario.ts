import { z } from 'zod';
import type { Db } from '../../src/db/client.ts';
import type { fakeEmail } from '../../tests/support/fakes.ts';
import type { PreviewClock } from '../clock.ts';

export type Person = { name: string; email: string };

export type PublishedPlan = { planId: string; publicToken: string; manageToken: string; checkInToken: string };

/** What a scenario can do; every call is recorded on the run's timeline. */
export type ScenarioContext = {
  clock: PreviewClock;
  db: Db;
  email: ReturnType<typeof fakeEmail>;
  creator: Person;
  /** People to commit, in order: Ben, Cara, Dev, … */
  people(count: number): Person[];
  /** A local date and time `days` after the run starts, at `hour`:00. */
  at(days: number, hour: number): { date: string; time: string };
  /** A local date and time `hours` after now, on the next 5-minute mark. */
  inHours(hours: number): { date: string; time: string };
  publish(plan: { minimum: number; when: { date: string; time: string }; deadline?: { date: string; time: string } }): Promise<PublishedPlan>;
  commit(person: Person): Promise<void>;
  callOff(): Promise<void>;
  /** Calls the plan off in the database, as the route does, but the signal to its workflow never arrives. */
  callOffWithoutSignal(): Promise<void>;
  /** Skips preview time to the instant `ms` from now. */
  skip(ms: number, why: string): Promise<void>;
  /** Lets the plan's workflow run to its end (time skips on its own), then catches the clock up. */
  finish(): Promise<void>;
  answerCheckIn(question: 'happened' | 'attended', answer: 'yes' | 'no'): Promise<void>;
  note(text: string): void;
  /** The plan's state in the database now. */
  planState(): Promise<string>;
  plan(): PublishedPlan;
};

type Field = { name: string; label: string; type: 'number' | 'select'; options?: string[]; value: string; min?: number; max?: number };

/** A behaviour with no screen, run on its own clock and database with inputs the operator picks. */
export type Scenario<I = Record<string, unknown>> = {
  id: string;
  title: string;
  summary: string;
  inputs: z.ZodType<I>;
  fields: Field[];
  run(ctx: ScenarioContext, input: I): Promise<void>;
};

type NumberSpec = { kind: 'number'; label: string; min: number; max: number; value: number };
type ChoiceSpec = { kind: 'select'; label: string; options: readonly string[]; value: string };
type InputSpec = NumberSpec | ChoiceSpec;

export const num = (label: string, min: number, max: number, value: number): NumberSpec => ({ kind: 'number', label, min, max, value });
export const choice = (label: string, options: readonly string[], value: string): ChoiceSpec => ({ kind: 'select', label, options, value });

/** The zod schema (messages name the field) and the form fields for a scenario's inputs. */
export function defineInputs<S extends Record<string, InputSpec>>(specs: S) {
  const shape: Record<string, z.ZodType> = {};
  const fields: Field[] = [];
  for (const [name, spec] of Object.entries(specs)) {
    if (spec.kind === 'number') {
      shape[name] = z.coerce
        .number({ message: `${spec.label}: a whole number` })
        .int(`${spec.label}: a whole number`)
        .min(spec.min, `${spec.label}: at least ${spec.min}`)
        .max(spec.max, `${spec.label}: at most ${spec.max}`);
      fields.push({ name, label: spec.label, type: 'number', value: String(spec.value), min: spec.min, max: spec.max });
    } else {
      shape[name] = z.enum(spec.options as [string, ...string[]], { message: `${spec.label}: pick one of the options` });
      fields.push({ name, label: spec.label, type: 'select', options: [...spec.options], value: spec.value });
    }
  }
  type Out = { [K in keyof S]: S[K] extends { kind: 'number' } ? number : string };
  return { inputs: z.object(shape) as unknown as z.ZodType<Out>, fields };
}
