import { dbAdmin } from "@playa-os/db/client";
import { discountCodes, scholarships } from "@playa-os/db/schema";
import { ConflictError, NotFoundError } from "@playa-os/portal-infra/errors";
import { and, eq, isNull } from "drizzle-orm";

import { GivebutterClient } from "../givebutter/client";
import { getGivebutterSecrets } from "../givebutter/credentials";
import type { PaymentReadScope } from "../payments/read-scope";

/**
 * Scholarship totals for one resolved scope (ADR-132). The caller resolves the scope first, so the
 * year is never a clock or active-year guess: with `eventId` the event's rows, else the year's
 * annual (`event_id IS NULL`) rows, so a backfilled row that keeps its year is never mixed in.
 */
export async function getScholarshipStats(orgId: string, scope: PaymentReadScope) {
  const { year, eventId } = scope;
  const rows = await dbAdmin
    .select({ status: scholarships.status, amount: scholarships.discountAmount })
    .from(scholarships)
    .where(
      and(
        eq(scholarships.orgId, orgId),
        eventId ? eq(scholarships.eventId, eventId) : and(eq(scholarships.year, year), isNull(scholarships.eventId)),
      ),
    );
  return {
    totalAssigned: rows.filter((r) => r.status === "assigned").length,
    totalUsed: rows.filter((r) => r.status === "used").length,
    totalExpired: rows.filter((r) => r.status === "expired").length,
    totalAmount: rows.reduce((s, r) => s + Number(r.amount), 0),
    usedAmount: rows.filter((r) => r.status === "used").reduce((s, r) => s + Number(r.amount), 0),
  };
}
export async function readScholarshipProviderState(orgId: string, id: string) {
  const scholarship = await dbAdmin.query.scholarships.findFirst({
    where: and(eq(scholarships.orgId, orgId), eq(scholarships.id, id)),
    columns: { discountCodeId: true },
  });
  if (!scholarship) throw new NotFoundError("Scholarship");
  if (!scholarship.discountCodeId) throw new ConflictError("No Givebutter code linked to this scholarship");
  const code = await dbAdmin.query.discountCodes.findFirst({
    where: and(eq(discountCodes.orgId, orgId), eq(discountCodes.id, scholarship.discountCodeId)),
  });
  if (!code?.givebutterCampaignId || !code.givebutterDiscountCodeId)
    throw new ConflictError("No Givebutter code linked to this scholarship");
  const secrets = await getGivebutterSecrets(orgId);
  if (!secrets?.apiKey) throw new ConflictError("Givebutter is not configured");
  const state = await new GivebutterClient(secrets.apiKey).getDiscountCode(
    code.givebutterCampaignId,
    code.givebutterDiscountCodeId,
  );
  return { codeId: code.id, givebutterActive: state.active, givebutterUsed: state.used };
}
export async function refreshScholarshipProviderState(orgId: string, id: string) {
  // Read Givebutter before taking the row lock so a slow provider never holds it.
  const state = await readScholarshipProviderState(orgId, id);
  return dbAdmin.transaction(async (tx) => {
    const [scholarship] = await tx
      .select({ status: scholarships.status, discountCodeId: scholarships.discountCodeId })
      .from(scholarships)
      .where(and(eq(scholarships.orgId, orgId), eq(scholarships.id, id)))
      .for("update")
      .limit(1);
    if (!scholarship) throw new NotFoundError("Scholarship");
    if (scholarship.discountCodeId !== state.codeId)
      throw new ConflictError("Scholarship code changed during refresh; retry");
    await tx
      .update(discountCodes)
      .set({
        isActive: scholarship.status === "assigned" && state.givebutterActive,
        currentUses: state.givebutterUsed,
        updatedAt: new Date().toISOString(),
      })
      .where(and(eq(discountCodes.orgId, orgId), eq(discountCodes.id, state.codeId)));
    return { givebutterActive: state.givebutterActive, givebutterUsed: state.givebutterUsed };
  });
}
