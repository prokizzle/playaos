import type { ReactNode } from "react";

import { dbAdmin } from "@playa-os/db/client";
import { addOns, memberAddOns } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { definitionScope, effectiveDefinitionsByName } from "@playa-os/portal-data/dues/definition-scope";
import { ForbiddenError } from "@playa-os/portal-infra/errors";
import { and, asc, eq, isNull } from "drizzle-orm";

import { EventRequiredNotice } from "@/components/event-required-notice";
import { financeScopeActor } from "@/lib/finance-event-scope";
import {
  eventScopeToken,
  type RenderableEventScope,
  type RequestEventScope,
  resolveRenderedEventScope,
} from "@/lib/request-event-scope";

import { MemberAddOnAttestationButton } from "./member-add-on-attestation-button";
import { setMemberAddOnAttestation } from "./member-add-ons-actions";

type AddOnStatus = "pending" | "purchased" | "refunded";

function statusBadge(status: AddOnStatus | null) {
  if (status === "purchased") {
    return <span className="badge badge-success badge-sm">Purchased</span>;
  }
  if (status === "refunded") {
    return <span className="badge badge-warning badge-sm">Refunded</span>;
  }
  if (status === "pending") {
    return <span className="badge badge-ghost badge-sm">Pending</span>;
  }
  return <span className="badge badge-outline badge-sm">—</span>;
}

interface MemberAddOnsPanelProps {
  memberId: string;
  orgId: string;
  /** The scope the member page rendered (#2352 review): the panel never reads the request's selection. */
  scope: RequestEventScope;
}

function PanelNotice({ children }: { children: ReactNode }) {
  return (
    <div className="card mb-8 bg-base-100 shadow">
      <div className="card-body">
        <h2 className="card-title">Add-ons</h2>
        {children}
      </div>
    </div>
  );
}

/** A scope the panel cannot attest against: choose an event, set a year, or the event is gone. */
function UnrenderableScope({
  memberId,
  scope,
}: {
  memberId: string;
  scope: Exclude<RequestEventScope, { kind: "event" | "annual" }>;
}) {
  if (scope.kind === "event_required") {
    return (
      <PanelNotice>
        <EventRequiredNotice year={scope.year} candidates={scope.candidates} action={`/admin/members/${memberId}`} />
      </PanelNotice>
    );
  }
  const message =
    scope.kind === "event_not_found"
      ? "The selected event is not available, so add-ons cannot be shown."
      : scope.reason === "undated_event"
        ? "This event has no dates or camp year — set its dates to manage add-ons."
        : "No active camp year — set one in Bookkeeping to manage add-ons.";
  return (
    <PanelNotice>
      <p className="text-base-content/60 text-sm">{message}</p>
    </PanelNotice>
  );
}

/**
 * The add-ons the rendered scope offers and this member's selections for it (ADR-129).
 * Event path: the event's own add-ons plus reusable ones (event-owned wins by name), and the
 * member's selections for that event. Annual path: that year's add-ons and selections.
 */
async function loadScopedAddOns(orgId: string, memberId: string, scope: RenderableEventScope) {
  const eventId = scope.kind === "event" ? scope.event.id : null;
  const [definitions, memberRows] = await Promise.all([
    dbAdmin
      .select({
        id: addOns.id,
        name: addOns.name,
        eventId: addOns.eventId,
        displayName: addOns.displayName,
        isActive: addOns.isActive,
        countsForTierEligibility: addOns.countsForTierEligibility,
      })
      .from(addOns)
      .where(and(eq(addOns.orgId, orgId), definitionScope(addOns, { eventId, year: scope.year })))
      .orderBy(asc(addOns.displayName)),
    dbAdmin
      .select({
        addOnId: memberAddOns.addOnId,
        status: memberAddOns.status,
      })
      .from(memberAddOns)
      .where(
        and(
          eq(memberAddOns.orgId, orgId),
          eq(memberAddOns.memberId, memberId),
          eventId
            ? eq(memberAddOns.eventId, eventId)
            : and(eq(memberAddOns.year, scope.year), isNull(memberAddOns.eventId)),
        ),
      ),
  ]);
  return { orgAddOns: eventId ? effectiveDefinitionsByName(definitions) : definitions, memberRows };
}

export async function MemberAddOnsPanel({ memberId, orgId, scope: pageScope }: MemberAddOnsPanelProps) {
  // ADR-132: the page's resolved scope, never the request's selection or the clock.
  if (pageScope.kind !== "event" && pageScope.kind !== "annual") {
    return <UnrenderableScope memberId={memberId} scope={pageScope} />;
  }
  const { profileId, role } = await requireOrgContext();
  // Finance delegates attest add-ons (the action re-checks the role); others keep their own role.
  const hasFinance = await hasAdminRole("finance");
  const scopeActor = financeScopeActor({ orgId, profileId, role }, hasFinance);
  // Re-authorized for this panel's actor; read access, as the attestation action itself uses.
  const scope = await resolveRenderedEventScope(scopeActor, eventScopeToken(pageScope), "manage", {
    access: "read",
  }).catch((error: unknown) => {
    if (error instanceof ForbiddenError) return null;
    throw error;
  });
  if (!scope) return <UnrenderableScope memberId={memberId} scope={{ kind: "event_not_found" }} />;

  const { orgAddOns, memberRows } = await loadScopedAddOns(orgId, memberId, scope);
  // The rendered scope travels with every attestation so the action writes exactly this scope.
  const attest = setMemberAddOnAttestation.bind(null, eventScopeToken(scope));

  const statusByAddOn = new Map<string, AddOnStatus>(memberRows.map((row) => [row.addOnId, row.status as AddOnStatus]));

  if (orgAddOns.length === 0) {
    return (
      <div className="card mb-8 bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Add-ons</h2>
          <p className="text-base-content/60 text-sm">
            No add-ons defined for {scope.kind === "event" ? scope.event.name : scope.year}. Configure add-ons in{" "}
            <span className="font-mono">Settings → Add-ons</span>.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div key={eventScopeToken(scope)} className="card mb-8 bg-base-100 shadow">
      <div className="card-body">
        <h2 className="card-title">Add-ons</h2>
        <p className="text-base-content/60 text-sm">
          Mark member purchases and refunds for tier-eligibility add-ons. Status updates flow into pay-dues tier
          eligibility immediately.
        </p>
        <div className="mt-4 space-y-2">
          {orgAddOns.map((addOn) => {
            const status = statusByAddOn.get(addOn.id) ?? null;
            const isPurchased = status === "purchased";
            return (
              <div
                key={addOn.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-base-300 bg-base-200 p-3"
              >
                <div className="flex flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{addOn.displayName}</span>
                    {!addOn.isActive && <span className="badge badge-ghost badge-sm">Inactive</span>}
                    {addOn.countsForTierEligibility && <span className="badge badge-info badge-sm">Tier-gating</span>}
                  </div>
                  <div>{statusBadge(status)}</div>
                </div>
                <div className="flex items-center gap-2">
                  {isPurchased ? (
                    <MemberAddOnAttestationButton
                      memberId={memberId}
                      addOnId={addOn.id}
                      newStatus="refunded"
                      label="Mark refunded"
                      action={attest}
                    />
                  ) : (
                    <MemberAddOnAttestationButton
                      memberId={memberId}
                      addOnId={addOn.id}
                      newStatus="purchased"
                      label="Mark purchased"
                      action={attest}
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
