import { dbAdmin } from "@playa-os/db/client";
import { shelterAssignments, shelters } from "@playa-os/db/schema";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { and, desc, eq } from "drizzle-orm";

import { transferShelterOwnership } from "../../shelters/actions";
import { MakeOwnerButton } from "./make-owner-button";

interface AdminMemberShelterPanelProps {
  memberId: string;
  orgId: string;
}

/**
 * Shows this member's shelter assignment for the active camp year, with an
 * inline "Make Owner" action for confirmed non-owner assignments.
 */
export async function AdminMemberShelterPanel({ memberId, orgId }: AdminMemberShelterPanelProps) {
  const activeYear = await getActiveYear(orgId);
  if (!activeYear) return null;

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
        eq(shelters.year, activeYear.year),
      ),
    )
    // A member can theoretically end up with more than one confirmed assignment; pick
    // the most recently created one deterministically rather than an arbitrary row.
    .orderBy(desc(shelterAssignments.createdAt))
    .limit(1)
    .then((rows) => rows[0]);

  if (!assignment) return null;

  return (
    <div className="card mb-8 bg-base-100 shadow">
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
          {!assignment.isOwner && (
            <MakeOwnerButton shelterId={assignment.shelterId} memberId={memberId} action={transferShelterOwnership} />
          )}
        </div>
      </div>
    </div>
  );
}
