import type { PlayaOSClient } from "@playaos/api-client";

import { financeRequest } from "./finance-error";

/** ADR-132 scope: a year with one event reads/writes that event; a year with several needs `eventId`. */
export interface ScholarshipScope {
  year?: number;
  eventId?: string;
}
export function buildScholarshipsDomain(getClient: () => PlayaOSClient) {
  return {
    async page(scope: ScholarshipScope = {}) {
      const data = await getClient().scholarships.adminPage(scope);
      const profile = (row: { id: string; name: string | null; email: string | null } | null) =>
        row ? { ...row, email: row.email ?? "" } : null;
      return {
        year: data.year,
        eventId: data.eventId,
        scholarships: data.scholarships.map((row) => ({
          id: row.id,
          user_id: row.userId,
          promo_code: row.promoCode,
          discount_amount: Number(row.discountAmount),
          reason: row.reason,
          status: row.status,
          year: row.year,
          used_at: row.usedAt,
          created_at: row.createdAt ?? "",
          profile: profile(row.profile),
        })),
        availableMembers: data.availableMembers.map((row) => ({ ...row, email: row.email ?? "" })),
        usersWithSucceededPayment: new Set(data.usersWithSucceededPayment),
        paymentLookupErrorMessage: data.paymentLookupErrorMessage,
        paymentLookupError: null,
        discountsApplied: data.discountsApplied.map((row) => ({
          id: row.id,
          discount: Number(row.discount ?? 0),
          description: row.description ?? "",
          created_at: row.createdAt ?? "",
          profile: profile(row.profile),
        })),
        errors: { scholarships: null, members: null, discounts: null },
        stats: data.stats,
      };
    },
    create(input: { userId: string; promoCode: string; discountAmount: number; reason?: string } & ScholarshipScope) {
      return financeRequest(() =>
        getClient().scholarships.create({
          ...input,
          promoCode: input.promoCode.trim().toUpperCase(),
          providerManaged: true,
        }),
      );
    },
    updateStatus(id: string, status: "assigned" | "used" | "expired") {
      return financeRequest(() =>
        getClient().scholarships.updateStatus(id, status, { verifyProvider: status === "used", providerManaged: true }),
      );
    },
    remove(id: string) {
      return financeRequest(() => getClient().scholarships.remove(id, { providerManaged: true }));
    },
    async refresh(id: string) {
      const row = await financeRequest(() => getClient().scholarships.refresh(id));
      return { givebutter_active: row.givebutterActive, givebutter_used: row.givebutterUsed };
    },
    stats(scope: ScholarshipScope = {}) {
      return getClient().scholarships.stats(scope);
    },
  };
}
export type ScholarshipsDomain = ReturnType<typeof buildScholarshipsDomain>;
