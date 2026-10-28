import { z } from 'zod';
import { isFutureIsoDate, isRealIsoDate } from '@/lib/birthday';

export const stepBasicsSchema = z.object({
  firstName: z.string().trim().min(1, 'We need your first name'),
  lastName: z.string().trim().min(1, 'We need your last name'),
  phone: z
    .string()
    .regex(/^[\d\s().+-]{7,}$/, 'Phone needs to look like a phone number')
    .refine((v) => (v.match(/\d/g)?.length ?? 0) >= 7, 'Phone needs at least 7 digits'),
  birthday: z
    .string()
    .trim()
    .min(1, 'Birthday is required')
    .refine((value) => isRealIsoDate(value), 'Birthday must be a real date')
    .refine((value) => !isFutureIsoDate(value), 'Birthday must be in the past'),
  homeCity: z.string().optional(),
});

export type StepBasicsData = z.infer<typeof stepBasicsSchema>;
