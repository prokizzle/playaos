import { z } from "@hono/zod-openapi";

export const ReferralSchema = z
  .object({
    id: z.string().uuid(),
    referrerId: z.string().uuid().openapi({ description: "Referring member profile id" }),
    referredEmail: z.string(),
    referredName: z.string().nullable(),
    status: z.enum(["pending", "joined", "declined"]).openapi({ description: "Referral lifecycle status" }),
    createdAt: z.string().openapi({ description: "ISO timestamp the referral was created" }),
    orgId: z.string().uuid(),
  })
  .openapi("Referral");

export const ReferralErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("ReferralError");
