import { z } from "zod";

const isoDateTimeWithOffsetSchema = z.string().datetime({ offset: true });
const utcDateTimeWithoutOffset = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})$/;

// Givebutter discount-code APIs return UTC timestamps without an offset. Normalize
// every accepted API timestamp to explicit ISO UTC before any database writes.
const givebutterDateTimeSchema = z.string().transform((value, ctx) => {
  if (isoDateTimeWithOffsetSchema.safeParse(value).success) {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }

  const match = value.match(utcDateTimeWithoutOffset);
  if (match) {
    const normalized = `${match[1]}T${match[2]}Z`;
    const parsed = new Date(normalized);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }

  ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Invalid datetime" });
  return z.NEVER;
});

export const gbPaginatedMetaSchema = z
  .object({
    current_page: z.number(),
    last_page: z.number(),
    per_page: z.number(),
    total: z.number(),
  })
  .passthrough();

const gbPaginatedLinksSchema = z
  .object({
    first: z.string().nullable(),
    last: z.string().nullable(),
    prev: z.string().nullable(),
    next: z.string().nullable(),
  })
  .passthrough();

export const gbPaginatedSchema = <T extends z.ZodTypeAny>(item: T) =>
  z
    .object({
      data: z.array(item),
      links: gbPaginatedLinksSchema,
      meta: gbPaginatedMetaSchema,
    })
    .passthrough();

export const gbDiscountCodeSchema = z
  .object({
    id: z.number(),
    campaign_id: z.number(),
    code: z.string(),
    type: z.string(),
    amount: z.number(),
    used: z.coerce.number(),
    uses: z.coerce.number().nullable(),
    active: z.boolean(),
    items: z.array(z.number()).optional(),
    all_items: z.boolean().optional(),
    total_discount: z.string().optional(),
    starts_at: givebutterDateTimeSchema.nullable(),
    expires_at: givebutterDateTimeSchema.nullable(),
    created_at: givebutterDateTimeSchema,
    updated_at: givebutterDateTimeSchema,
  })
  .passthrough();
export type GbDiscountCode = z.infer<typeof gbDiscountCodeSchema>;

export const gbCampaignSchema = z
  .object({
    id: z.number(),
    code: z.string(),
    title: z.string(),
    type: z.string(),
    status: z.string(),
    url: z.string().nullable().optional(),
    event_id: z.number().nullable().optional(),
  })
  .passthrough();
export type GbCampaign = z.infer<typeof gbCampaignSchema>;

export const gbCampaignItemSchema = z
  .object({
    id: z.number(),
    campaign_id: z.number(),
    name: z.string(),
    description: z.string().nullable().optional(),
    price: z.coerce.number(),
    total_quantity: z.number().nullable().optional(),
    subtype: z.string().nullable().optional(),
    active: z.boolean(),
    retail_price: z.coerce.number().nullable().optional(),
  })
  .passthrough();
export type GbCampaignItem = z.infer<typeof gbCampaignItemSchema>;

export const gbWebhookActivitySchema = z
  .object({
    id: z.string(),
    webhook_id: z.string(),
    status: z.string(),
    status_description: z.string().nullable(),
    event: z.string(),
    url: z.string(),
    payload: z.unknown(),
    response: z.unknown(),
    created_at: givebutterDateTimeSchema,
    updated_at: givebutterDateTimeSchema,
  })
  .passthrough();
export type GbWebhookActivity = z.infer<typeof gbWebhookActivitySchema>;

export const gbTransactionLineItemSchema = z
  .object({
    type: z.string(),
    subtype: z.string().optional(),
    description: z.string(),
    price: z.number(),
    discount: z.number(),
    total: z.number(),
    quantity: z.number(),
  })
  .passthrough();

export const gbTransactionInnerSchema = z
  .object({
    id: z.string(),
    amount: z.number(),
    refunded: z.boolean().optional(),
    refunded_at: givebutterDateTimeSchema.nullable().optional(),
    captured: z.boolean().optional(),
    line_items: z.array(gbTransactionLineItemSchema),
  })
  .passthrough();

export const gbTransactionSchema = z
  .object({
    id: z.string(),
    campaign_id: z.number().optional(),
    status: z.string(),
    amount: z.number(),
    email: z.string(),
    first_name: z.string(),
    last_name: z.string(),
    payment_method: z.string(),
    created_at: givebutterDateTimeSchema,
    updated_at: givebutterDateTimeSchema,
    transactions: z.array(gbTransactionInnerSchema).optional(),
  })
  .passthrough();
export type GbTransaction = z.infer<typeof gbTransactionSchema>;
