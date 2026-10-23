import { ApiClientError } from "@playaos/api-client";
import { z } from "zod";

import { getPlayaosApiKey, getPlayaosApiUrl } from "../env";

const text = z.string().nullable();
const overviewSchema = z.object({
  year: z.number().int(),
  duesStatus: z.object({
    hasPaidBaseDues: z.boolean(),
    hasPaidRvDues: z.boolean(),
    ownsRvShelter: z.boolean(),
    rvAmperage: z.number().nullable(),
    rvType: text,
    totalPaid: z.number(),
  }),
  payments: z.array(
    z.object({ id: z.string(), amount: z.number(), paymentMethod: text, paymentStatus: text, paymentDate: text }),
  ),
  donationWidgetId: text,
});

/** Member-bound bridge until payment-overview is available in the published SDK. */
export function buildMemberPaymentsDomain(memberToken: string) {
  return {
    async getOverview() {
      if (!memberToken) throw new Error("Member payments requires a member token");
      const response = await fetch(`${getPlayaosApiUrl().replace(/\/$/, "")}/api/v1/members/me/payment-overview`, {
        cache: "no-store",
        headers: { Authorization: `Bearer ${getPlayaosApiKey()}`, "X-PlayaOS-Member-Token": memberToken },
      });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok)
        throw new ApiClientError(response.status, "PAYMENT_READ_FAILED", "Payment information is unavailable");
      const parsed = overviewSchema.safeParse(body);
      if (!parsed.success) throw new ApiClientError(502, "INVALID_RESPONSE", "Invalid payment overview response");
      const { duesStatus: status, payments, donationWidgetId } = parsed.data;
      return {
        duesStatus: {
          has_paid_base_dues: status.hasPaidBaseDues,
          has_paid_rv_dues: status.hasPaidRvDues,
          owns_rv_shelter: status.ownsRvShelter,
          rv_amperage: status.rvAmperage,
          rv_type: status.rvType,
          total_paid: status.totalPaid,
        },
        payments: payments.map((row) => ({
          id: row.id,
          amount: row.amount,
          payment_method: row.paymentMethod,
          payment_status: row.paymentStatus,
          payment_date: row.paymentDate,
        })),
        donationWidgetId,
      };
    },
  };
}
