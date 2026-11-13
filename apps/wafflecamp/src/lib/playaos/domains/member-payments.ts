import { ApiClientError, createClient, type MemberPaymentsOverview } from "@playaos/api-client";
import { z } from "zod";

import { getPlayaosApiKey, getPlayaosApiUrl } from "../env";
import type { EventSelectionScope } from "../event-selection";

const text = z.string().nullable();
const overviewSchema = z.object({
  year: z.number().int(),
  // The event read, or null on the annual path (ADR-132). Servers before playa-0i3qp.11.3.15 omit it.
  eventId: z.string().nullable().default(null),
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

/** Member-bound SDK reads; preserve the legacy projection for existing host consumers. */
export function buildMemberPaymentsDomain(memberToken: string) {
  return {
    /** `scope` is the member shell's selected event (#2509 review round 5); none reads the active year. */
    async getOverviewData(scope?: EventSelectionScope): Promise<MemberPaymentsOverview> {
      if (!memberToken) throw new Error("Member payments requires a member token");
      const body = await createClient({ baseUrl: getPlayaosApiUrl(), apiKey: getPlayaosApiKey() })
        .withMember(memberToken)
        .members.paymentOverview(scope);
      const parsed = overviewSchema.safeParse(body);
      if (!parsed.success) throw new ApiClientError(502, "INVALID_RESPONSE", "Invalid payment overview response");
      return parsed.data;
    },
    async getOverview() {
      const { duesStatus: status, payments, donationWidgetId } = await this.getOverviewData();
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
