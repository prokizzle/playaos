import { z } from 'zod';
import { HOW_HEARD_OPTIONS } from '@/types/application';

const howHeardValues = HOW_HEARD_OPTIONS.map((o) => o.value) as [string, ...string[]];

export const stepBackgroundSchema = z.object({
  howHeard: z.enum(howHeardValues, { errorMap: () => ({ message: 'Pick one to continue' }) }),
  burningManBefore: z.enum(['yes', 'no'], { errorMap: () => ({ message: 'Pick yes or no' }) }),
});

export type StepBackgroundData = z.infer<typeof stepBackgroundSchema>;
