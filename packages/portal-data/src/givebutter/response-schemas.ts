import { z } from "zod";

const campaignSchema = z.object({
  id: z.string(),
  title: z.string(),
  goal_amount: z.number().optional(),
  is_active: z.boolean().optional(),
});
export const campaignsSchema = z.object({ data: z.array(campaignSchema) });

const itemSchema = z.object({
  id: z.string(),
  name: z.string(),
  price: z.number().optional(),
  campaign_id: z.string(),
});
export const itemsSchema = z.object({ data: z.array(itemSchema) });

const transactionSchema = z.object({
  id: z.string(),
  amount: z.number(),
  status: z.string(),
  email: z.string().optional(),
  first_name: z.string().optional(),
  last_name: z.string().optional(),
  created_at: z.string(),
  campaign_id: z.string().optional(),
});
export const transactionsSchema = z.object({ data: z.array(transactionSchema) });
export const transactionResponseSchema = z.object({ data: transactionSchema });
