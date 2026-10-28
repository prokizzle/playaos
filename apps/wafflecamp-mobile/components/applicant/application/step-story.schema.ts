import { z } from 'zod';

export const stepStorySchema = z.object({
  aboutYourself: z.string().trim().min(50, 'Continue once you have added at least 50 characters'),
});

export type StepStoryData = z.infer<typeof stepStorySchema>;
