import type { z } from 'zod';

/** A behaviour with no screen, run on its own clock and database with inputs the operator picks. */
export type Scenario<I = Record<string, unknown>> = {
  id: string;
  title: string;
  summary: string;
  inputs: z.ZodType<I>;
  /** Form fields, in order, for the scenario's inputs. */
  fields: { name: string; label: string; type: 'number' | 'text' | 'select'; options?: string[]; value: string }[];
  run(ctx: unknown, input: I): Promise<void>;
};
