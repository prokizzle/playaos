import type { z } from "@hono/zod-openapi";
import type { getReferralById } from "@playa-os/db";

import type { ReferralSchema } from "./referrals-schemas";

type ReferralRow = Awaited<ReturnType<typeof getReferralById>>;

export function presentReferral(referral: NonNullable<ReferralRow>): z.infer<typeof ReferralSchema> {
  return {
    id: referral.id,
    referrerId: referral.referrerId,
    referredEmail: referral.referredEmail,
    referredName: referral.referredName,
    status: referral.status as z.infer<typeof ReferralSchema>["status"],
    createdAt: referral.createdAt,
    orgId: referral.orgId,
  };
}
