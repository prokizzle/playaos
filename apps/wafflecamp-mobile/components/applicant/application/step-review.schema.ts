import { z } from 'zod';

export const stepReviewSchema = z.object({
  agreesToPrinciples: z.literal(true, {
    errorMap: () => ({ message: 'Agree to the 10 Principles to send' }),
  }),
});

export type StepReviewValues = z.infer<typeof stepReviewSchema>;
