import { z } from 'zod';
import { SHELTER_TYPE_OPTIONS, TICKET_STATUS_OPTIONS } from '@/types/application';

const shelterValues = SHELTER_TYPE_OPTIONS.map((o) => o.value) as [string, ...string[]];
const ticketValues = TICKET_STATUS_OPTIONS.map((o) => o.value) as [string, ...string[]];

export const stepCampSchema = z.object({
  shelterType: z.enum(shelterValues, {
    errorMap: () => ({ message: 'Pick a shelter type' }),
  }),
  ticketStatus: z.enum(ticketValues, {
    errorMap: () => ({ message: 'Pick a ticket status' }),
  }),
  shelterMates: z.string().optional(),
});

export type StepCampData = z.infer<typeof stepCampSchema>;
