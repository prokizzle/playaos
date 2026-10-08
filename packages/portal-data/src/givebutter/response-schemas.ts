import { z } from "zod";

const campaignSchema = z.object({
  // Givebutter may return numeric campaign ids (same as transaction.campaign_id).
  id: z.union([z.string(), z.number()]),
  title: z.string(),
  goal_amount: z.number().optional(),
  is_active: z.boolean().optional(),
  status: z.string().optional(),
});
export const campaignsSchema = z.object({
  data: z.array(campaignSchema),
  meta: z.object({ last_page: z.coerce.number().int().nonnegative().nullish() }).optional(),
});

const itemSchema = z.object({
  id: z.string(),
  name: z.string(),
  price: z.number().optional(),
  campaign_id: z.string(),
});
export const itemsSchema = z.object({ data: z.array(itemSchema) });

const transactionLineItemSchema = z.object({
  type: z.string(),
  subtype: z.string().optional(),
  description: z.string(),
  price: z.number(),
  discount: z.number(),
  total: z.number(),
  quantity: z.number(),
});

const transactionLineSchema = z.object({
  id: z.string().optional(),
  amount: z.number().optional(),
  refunded: z.boolean().optional(),
  refunded_at: z.string().nullish(),
  // Required for promoting pending ACH settlements through processGivebutterPayment (PLA-1212).
  line_items: z.array(transactionLineItemSchema).optional(),
  captured_at: z.string().nullish(),
});

const transactionSchema = z.object({
  id: z.string(),
  amount: z.number(),
  status: z.string(),
  email: z.string().optional(),
  first_name: z.string().optional(),
  last_name: z.string().optional(),
  // Used when synthesizing a transaction.succeeded payload from the list API (PLA-1212).
  payment_method: z.string().optional(),
  created_at: z.string(),
  campaign_id: z.union([z.string(), z.number()]).optional(),
  refunded: z.boolean().optional(),
  transactions: z.array(transactionLineSchema).optional(),
});
export const transactionsSchema = z.object({ data: z.array(transactionSchema) });
export const transactionResponseSchema = z.object({ data: transactionSchema });
export type GivebutterApiTransaction = z.infer<typeof transactionSchema>;

// Givebutter exposes the per-webhook signing secret as the `signature` field
// (there is no `signing_secret`). It is `.nullish()` because Givebutter may return
// it null OR omit the key entirely on create/update — provisionGivebutterWebhook
// then re-reads the webhook to obtain it, so the schema must not reject the
// omitted-key response. Only the fields we read are validated; extras
// (last_status, timestamps, pagination envelope) are ignored.
const webhookSchema = z.object({
  id: z.string(),
  url: z.string(),
  signature: z.string().nullish(),
  name: z.string().nullable().optional(),
  events: z.array(z.string()).optional(),
  enabled: z.boolean().optional(),
});
// Givebutter returns webhook resources as a bare object for some mutations and
// as `{ data: ... }` for reads. Normalize both shapes for the client callers.
export const webhookResponseSchema = z.union([
  z.object({ data: webhookSchema }),
  webhookSchema.transform((data) => ({ data })),
]);
export const webhooksSchema = z.object({
  data: z.array(webhookSchema),
  meta: z.object({ last_page: z.coerce.number().int().nonnegative().nullish() }).optional(),
});

const webhookActivitySchema = z.object({
  id: z.string(),
  webhook_id: z.string().optional(),
  status: z.string(),
  status_description: z.string().nullish(),
  event: z.string(),
  url: z.string().optional(),
  payload: z.unknown(),
  response: z.unknown().optional(),
  created_at: z.string(),
  updated_at: z.string().optional(),
});
export const webhookActivitiesSchema = z.object({
  data: z.array(webhookActivitySchema),
  meta: z
    .object({
      current_page: z.coerce.number().int().nonnegative().nullish(),
      last_page: z.coerce.number().int().nonnegative().nullish(),
      per_page: z.coerce.number().int().nonnegative().nullish(),
      total: z.coerce.number().int().nonnegative().nullish(),
    })
    .optional(),
});
export type GivebutterWebhookActivity = z.infer<typeof webhookActivitySchema>;
