"use server";

import { dbAdmin } from "@playa-os/db/client";
import { addOns, memberAddOns, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq, isNull, sql } from "drizzle-orm";

// Member add-on attestation is a finance-scoped operation: it changes whether a
// member counts as having purchased a tier-eligibility-gating add-on. Server
// actions are independently callable (Next.js exposes them as POST endpoints),
// so each action re-checks the finance role — otherwise a non-finance admin
// could attest via direct invocation.
async function requireFinanceContext() {
  const ctx = await requireAdminContext();
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    throw new ValidationError("Finance role required.");
  }
  return ctx;
}

export async function setMemberAddOnAttestation(
  memberId: string,
  addOnId: string,
  newStatus: "purchased" | "refunded",
): Promise<{ success: boolean; error?: string }> {
  const result = await withErrorHandling(
    async () => {
      const { orgId, profileId } = await requireFinanceContext();

      // Validate the add-on belongs to the caller's org and pull its year — we
      // never trust a year passed from the client; derive it from the row so
      // the unique (member_id, add_on_id, year) target is correct.
      const addOnRows = await dbAdmin
        .select({ id: addOns.id, year: addOns.year })
        .from(addOns)
        .where(and(eq(addOns.id, addOnId), eq(addOns.orgId, orgId)))
        .limit(1);
      const addOn = addOnRows[0];
      if (!addOn) {
        throw new ValidationError("Add-on not found.");
      }

      // Validate the MEMBER also belongs to the caller's org. Without this,
      // any finance admin could insert a member_add_ons row for a member in
      // another org by passing a foreign memberId.
      const memberRows = await dbAdmin
        .select({ id: profiles.id })
        .from(profiles)
        .where(and(eq(profiles.id, memberId), eq(profiles.orgId, orgId)))
        .limit(1);
      if (!memberRows[0]) {
        throw new ValidationError("Member not found.");
      }

      const purchasedAtExpr =
        newStatus === "purchased" ? sql`COALESCE(${memberAddOns.purchasedAt}, NOW())` : memberAddOns.purchasedAt;
      const refundedAtExpr = newStatus === "refunded" ? sql`NOW()` : sql`NULL`;

      await dbAdmin
        .insert(memberAddOns)
        .values({
          orgId,
          memberId,
          addOnId,
          year: addOn.year,
          status: newStatus,
          source: "admin_attestation",
          attestedBy: profileId,
          purchasedAt: newStatus === "purchased" ? sql`NOW()` : null,
          refundedAt: newStatus === "refunded" ? sql`NOW()` : null,
        })
        .onConflictDoUpdate({
          target: [memberAddOns.orgId, memberAddOns.memberId, memberAddOns.addOnId, memberAddOns.year],
          targetWhere: isNull(memberAddOns.eventId),
          set: {
            status: newStatus,
            source: "admin_attestation",
            attestedBy: profileId,
            purchasedAt: purchasedAtExpr,
            refundedAt: refundedAtExpr,
            updatedAt: sql`NOW()`,
          },
        });

      invalidate.memberPayDues();
      // Mirror the admin-member-detail revalidation pattern from
      // updateProfileFull — adminProfiles() covers the list page and
      // adminMemberDetail() covers the [id] detail route.
      invalidate.adminProfiles();
      invalidate.adminMemberDetail(memberId);
    },
    { action: "setMemberAddOnAttestation" },
  );

  if (result.success) {
    return { success: true };
  }
  return { success: false, error: result.error };
}
