"use server";

import { dbAdmin } from "@playa-os/db/client";
import { addOns, eventParticipations, memberAddOns, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { definitionScope, effectiveDefinitionsByName } from "@playa-os/portal-data/dues/definition-scope";
import { invalidate } from "@playa-os/portal-infra/cache";
import { NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";

import { financeScopeActor } from "@/lib/finance-event-scope";
import { resolveRenderedEventScope } from "@/lib/request-event-scope";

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

/**
 * Attest a member's add-on purchase or refund for the scope the panel rendered (ADR-129/132).
 *
 * `scopeToken` is bound by the panel (`eventScopeToken(scope)`) and re-authorized here — never
 * re-read from the event cookie, never derived from the server clock. The add-on must be one the
 * rendered scope may use: event path = that event's own add-ons plus reusable ones; annual path =
 * that year's add-ons with no event. A row outside the scope is NotFoundError.
 */
export async function setMemberAddOnAttestation(
  scopeToken: string,
  memberId: string,
  addOnId: string,
  newStatus: "purchased" | "refunded",
): Promise<{ success: boolean; error?: string }> {
  const result = await withErrorHandling(
    async () => {
      const { orgId, profileId, role } = await requireFinanceContext();
      // requireFinanceContext threw unless hasAdminRole("finance") passed.
      // Read access: attesting a purchase or refund is reconciliation, which an archived event still
      // allows (ADR-132; allowlisted in event-scope-delegated-actor.test.ts).
      const scope = await resolveRenderedEventScope(
        financeScopeActor({ orgId, profileId, role }, true),
        scopeToken,
        "manage",
        { access: "read" },
      );
      const eventId = scope.kind === "event" ? scope.event.id : null;

      // The add-on must belong to the caller's org AND to the rendered scope, so a form rendered
      // for event A cannot attest event B's (or another year's) add-on.
      const inScope = definitionScope(addOns, { eventId, year: scope.year });
      const addOnRows = await dbAdmin
        .select({ id: addOns.id, name: addOns.name, eventId: addOns.eventId })
        .from(addOns)
        .where(and(eq(addOns.id, addOnId), eq(addOns.orgId, orgId), inScope))
        .limit(1);
      const target = addOnRows[0];
      if (!target) {
        throw new NotFoundError("Add-on");
      }

      // On the event path the panel lists effectiveDefinitionsByName(...): a reusable add-on is
      // hidden when the event owns one with the same name. Apply the same rule here so a crafted
      // call cannot attest the shadowed reusable row. Event-owned names are unique per event
      // (add_ons_event_org_name_key), so only a reusable target can lose.
      if (eventId && target.eventId === null) {
        const sameName = await dbAdmin
          .select({ id: addOns.id, name: addOns.name, eventId: addOns.eventId })
          .from(addOns)
          .where(and(eq(addOns.orgId, orgId), eq(addOns.name, target.name), inScope))
          // At most one reusable and one event-owned row per name (unique indexes).
          .limit(2);
        if (!effectiveDefinitionsByName(sameName).some((row) => row.id === target.id)) {
          throw new NotFoundError("Add-on");
        }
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
        throw new NotFoundError("Member");
      }

      // Event selections reference the member's participation in that event
      // (member_add_ons_participant_same_event_fkey); refuse cleanly instead of an FK error.
      if (eventId) {
        const participationRows = await dbAdmin
          .select({ profileId: eventParticipations.profileId })
          .from(eventParticipations)
          .where(
            and(
              eq(eventParticipations.orgId, orgId),
              eq(eventParticipations.eventId, eventId),
              eq(eventParticipations.profileId, memberId),
            ),
          )
          .limit(1);
        if (!participationRows[0]) {
          throw new NotFoundError("Event participation", memberId);
        }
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
          // Event selections are keyed by event (year stays null, matching the payment
          // processors); annual selections by the rendered year.
          eventId,
          year: eventId ? null : scope.year,
          status: newStatus,
          source: "admin_attestation",
          attestedBy: profileId,
          purchasedAt: newStatus === "purchased" ? sql`NOW()` : null,
          refundedAt: newStatus === "refunded" ? sql`NOW()` : null,
        })
        .onConflictDoUpdate({
          target: eventId
            ? [memberAddOns.orgId, memberAddOns.eventId, memberAddOns.memberId, memberAddOns.addOnId]
            : [memberAddOns.orgId, memberAddOns.memberId, memberAddOns.addOnId, memberAddOns.year],
          targetWhere: eventId ? isNotNull(memberAddOns.eventId) : isNull(memberAddOns.eventId),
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
