import { z } from "zod";
export const filterCriteriaSchema = z.object({
  status: z.array(z.string()).optional(),
  paymentStatus: z.array(z.string()).optional(),
  isAttending: z.boolean().optional(),
  isBuildWeek: z.boolean().optional(),
  tagIds: z.array(z.string()).optional(),
  roles: z.array(z.string()).optional(),
  memberIds: z.array(z.string()).optional(),
});

export type FilterCriteria = z.infer<typeof filterCriteriaSchema>;
