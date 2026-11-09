import { dbAdmin } from "@playa-os/db/client";
import { shelterAssignments, shelters } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { ForbiddenError } from "@playa-os/portal-infra/errors";
import { and, desc, eq } from "drizzle-orm";

import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { eventScopeToken, type RequestEventScope, resolveRenderedEventScope } from "@/lib/request-event-scope";

import { transferShelterOwnership } from "../../shelters/actions";
import { assignmentScopeWhere, shelterScopeWhere, toShelterScope } from "../../shelters/shelter-scope";
import { MakeOwnerButton } from "./make-owner-button";

interface AdminMemberShelterPanelProps {
  memberId: string;
  orgId: string;
  /** The scope the member page rendered (#2352 review): the panel never reads the request's selection. */
  scope: RequestEventScope;
}

/**
 * Shows this member's shelter assignment in the selected event (or the annual year), with an
 * inline "Make Owner" action for confirmed non-owner assignments. Reading the panel is open to any
 * admin who can see the member page (finance and membership delegates included), so the scope is
 * resolved for reading. The action is an operations write, so it is offered only to callers with
 * the operations role; it re-checks the role itself.
 */
export async function AdminMemberShelterPanel({ memberId, orgId, scope: pageScope }: AdminMemberShelterPanelProps) {
  // ADR-132: the page's resolved scope, never the request's selection or the clock.
  if (pageScope.kind !== "event" && pageScope.kind !== "annual") return null;
  const { profileId, role } = await requireOrgContext();
  const hasOperations = await hasAdminRole("operations");
  const scopeActor = delegatedScopeActor({ orgId, profileId, role }, hasOperations);
  // Re-authorized for this panel's actor; read access, so an archived event still shows.
  const scope = await resolveRenderedEventScope(scopeActor, eventScopeToken(pageScope), "read_description", {
    access: "read",
  }).catch((error: unknown) => {
    if (error instanceof ForbiddenError) return null;
    throw error;
  });
  if (!scope) return null;
  const shelterScope = toShelterScope(scope);
  // An archived event is read-only (ADR-132): the transfer would be refused, so it is not offered.
  const canTransfer = hasOperations && !(scope.kind === "event" && scope.event.status === "archived");

  const assignment = await dbAdmin
    .select({
      shelterId: shelters.id,
      shelterName: shelters.name,
      shelterType: shelters.shelterType,
      isOwner: shelterAssignments.isOwner,
      status: shelterAssignments.status,
    })
    .from(shelterAssignments)
    .innerJoin(shelters, and(eq(shelterAssignments.shelterId, shelters.id), eq(shelters.orgId, orgId)))
    .where(
      and(
        eq(shelterAssignments.userId, memberId),
        eq(shelterAssignments.orgId, orgId),
        eq(shelterAssignments.status, "confirmed"),
        assignmentScopeWhere(shelterScope),
        shelterScopeWhere(shelterScope),
      ),
    )
    // A member can theoretically end up with more than one confirmed assignment; pick
    // the most recently created one deterministically rather than an arbitrary row.
    .orderBy(desc(shelterAssignments.createdAt))
    .limit(1)
    .then((rows) => rows[0]);

  if (!assignment) return null;

  return (
    <div key={eventScopeToken(scope)} className="card mb-8 bg-base-100 shadow">
      <div className="card-body">
        <h2 className="card-title">Shelter</h2>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-base-300 bg-base-200 p-3">
          <div className="flex flex-col gap-1">
            <span className="font-medium">{assignment.shelterName || "Unnamed shelter"}</span>
            <div className="flex items-center gap-2">
              <span className="badge badge-outline badge-sm capitalize">{assignment.shelterType}</span>
              {assignment.isOwner && <span className="badge badge-success badge-sm">Owner</span>}
            </div>
          </div>
          {/* Rendered for owners too: a transfer re-renders this member as the owner, and the
              control must stay mounted so its fee warning survives until it is dismissed. */}
          {canTransfer && (
            <MakeOwnerButton
              key={assignment.shelterId}
              shelterId={assignment.shelterId}
              memberId={memberId}
              isOwner={assignment.isOwner === true}
              action={transferShelterOwnership.bind(null, eventScopeToken(scope))}
            />
          )}
        </div>
      </div>
    </div>
  );
}
