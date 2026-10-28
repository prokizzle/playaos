import { z } from 'zod';
import { BUILD_ARRIVAL_OPTIONS, STRIKE_DEPARTURE_OPTIONS } from '@/types/application';

const buildArrivalValues = BUILD_ARRIVAL_OPTIONS.map((o) => o.value) as [string, ...string[]];
const strikeDepartureValues = STRIKE_DEPARTURE_OPTIONS.map((o) => o.value) as [string, ...string[]];

export const stepContributeSchema = z
  .object({
    buildAvailable: z.boolean(),
    buildArrival: z.string().optional(),
    buildSkills: z.string().optional(),
    strikeAvailable: z.boolean(),
    strikeDeparture: z.string().optional(),
    strikeHelp: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.buildAvailable) {
      if (!data.buildArrival || !buildArrivalValues.includes(data.buildArrival)) {
        ctx.addIssue({
          code: 'custom',
          path: ['buildArrival'],
          message: 'Pick a build arrival date',
        });
      }
      if (!data.buildSkills) {
        ctx.addIssue({
          code: 'custom',
          path: ['buildSkills'],
          message: 'Pick at least one build skill',
        });
      }
    }
    if (data.strikeAvailable) {
      if (!data.strikeDeparture || !strikeDepartureValues.includes(data.strikeDeparture)) {
        ctx.addIssue({
          code: 'custom',
          path: ['strikeDeparture'],
          message: 'Pick a strike departure date',
        });
      }
      if (!data.strikeHelp) {
        ctx.addIssue({
          code: 'custom',
          path: ['strikeHelp'],
          message: 'Pick at least one strike skill',
        });
      }
    }
  });

export type StepContributeData = z.infer<typeof stepContributeSchema>;
