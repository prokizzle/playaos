import Link from "next/link";

import { dbAdmin } from "@playa-os/db/client";
import { memberDuesStatus, profiles, shelterAssignments, shelters } from "@playa-os/db/schema";
import { SheltersTable } from "@playa-os/portal-ui/admin/shelters-table";
import { Badge, Button, Card } from "@playaos/ui-kit";
import { and, desc, eq, inArray } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Map as MapIcon } from "lucide-react";

import { AdminScopeUnavailable } from "@/components/admin-scope-unavailable";
import { requireEventFeatureInScope } from "@/lib/event-features";
import { getOperationsPageScope, OPERATIONS_ROLE_REQUIRED } from "@/lib/operations-event-scope";
import { eventScopeToken } from "@/lib/request-event-scope";

import { adminDeleteShelter, approveShelterAssignment, removeShelterAssignment, updateShelter } from "./actions";
import { assignmentScopeWhere, shelterScopeWhere, toShelterScope } from "./shelter-scope";

export default async function AdminSheltersPage() {
  const page = await getOperationsPageScope();
  if (!page) {
    return (
      <div className="space-y-6">
        <h1 className="font-bold text-2xl">Shelters</h1>
        <Card>
          <p className="text-base-content/60">{OPERATIONS_ROLE_REQUIRED} to manage shelters.</p>
        </Card>
      </div>
    );
  }
  const { orgId, scope } = page;
  // ADR-132: the selected event, the year's single event, or the annual path; never the clock.
  await requireEventFeatureInScope("ShelterManagement", orgId, scope.kind === "event" ? scope.event.id : null);
  if (scope.kind !== "event" && scope.kind !== "annual") {
    return (
      <div className="space-y-6">
        <h1 className="font-bold text-2xl">Shelters</h1>
        <AdminScopeUnavailable scope={scope} action="/admin/shelters" feature="shelters" />
      </div>
    );
  }
  const shelterScope = toShelterScope(scope);
  // An archived event is shown read-only: no mutation is rendered, and every write action refuses.
  // ADR-132: an archived event loads read-only; every action re-resolves with write access and is
  // refused centrally, so this flag only hides controls.
  const readOnly = scope.kind === "event" && scope.event.status === "archived";
  const token = eventScopeToken(scope);

  // V1: scope owner_profiles JOIN to orgId so a cross-tenant ownerUserId
  // on shelters cannot leak owner name.
  const ownerProfiles = alias(profiles, "owner_profiles");

  const shelterRows = await dbAdmin
    .select({
      id: shelters.id,
      name: shelters.name,
      shelterType: shelters.shelterType,
      rvLengthFt: shelters.rvLengthFt,
      rvAmperage: shelters.rvAmperage,
      shelterLengthFt: shelters.shelterLengthFt,
      shelterWidthFt: shelters.shelterWidthFt,
      shelterHeightFt: shelters.shelterHeightFt,
      needsPower: shelters.needsPower,
      needsPumping: shelters.needsPumping,
      shelterDescription: shelters.shelterDescription,
      maxOccupants: shelters.maxOccupants,
      ownerUserId: shelters.ownerUserId,
      ownerName: ownerProfiles.name,
    })
    .from(shelters)
    .leftJoin(ownerProfiles, and(eq(shelters.ownerUserId, ownerProfiles.id), eq(ownerProfiles.orgId, orgId)))
    .where(and(shelterScopeWhere(shelterScope), eq(shelters.orgId, orgId)))
    .orderBy(desc(shelters.createdAt));

  const shelterIds = shelterRows.map((s) => s.id);

  // V1: scope assignment query + JOIN to orgId.
  const assignmentRows =
    shelterIds.length > 0
      ? await dbAdmin
          .select({
            id: shelterAssignments.id,
            shelterId: shelterAssignments.shelterId,
            userId: shelterAssignments.userId,
            isOwner: shelterAssignments.isOwner,
            status: shelterAssignments.status,
            profileId: profiles.id,
            profileName: profiles.name,
          })
          .from(shelterAssignments)
          .leftJoin(profiles, and(eq(shelterAssignments.userId, profiles.id), eq(profiles.orgId, orgId)))
          .where(
            and(
              eq(shelterAssignments.orgId, orgId),
              assignmentScopeWhere(shelterScope),
              inArray(shelterAssignments.shelterId, shelterIds),
            ),
          )
      : [];

  const assignmentsByShelter = new Map<
    string,
    Array<{ assignment_id: string; id: string; name: string; is_owner: boolean; status: string }>
  >();
  for (const a of assignmentRows) {
    const list = assignmentsByShelter.get(a.shelterId) ?? [];
    list.push({
      assignment_id: a.id,
      id: a.profileId ?? a.userId,
      name: a.profileName ?? "Unknown",
      is_owner: a.isOwner ?? false,
      status: a.status ?? "pending",
    });
    assignmentsByShelter.set(a.shelterId, list);
  }

  // RV dues status is kept per camp year only. An event's RV dues are not known yet, so they are
  // reported as unknown (null, no badge) rather than as unpaid.
  const duesStatusRows = shelterScope.eventId
    ? []
    : await dbAdmin
        .select({
          userId: memberDuesStatus.userId,
          hasPaidRvDues: memberDuesStatus.hasPaidRvDues,
          ownsRvShelter: memberDuesStatus.ownsRvShelter,
        })
        .from(memberDuesStatus)
        .where(and(eq(memberDuesStatus.orgId, orgId), eq(memberDuesStatus.year, shelterScope.year)));

  const rvDuesMap = new Map(
    duesStatusRows
      .filter((d) => d.ownsRvShelter && d.userId !== null)
      .map((d) => [d.userId as string, d.hasPaidRvDues ?? false]),
  );

  const transformedShelters = shelterRows.map((s) => ({
    id: s.id,
    name: s.name,
    shelter_type: s.shelterType,
    rv_length_ft: s.rvLengthFt ?? null,
    rv_amperage: s.rvAmperage ?? null,
    shelter_length_ft: s.shelterLengthFt ? Number(s.shelterLengthFt) : null,
    shelter_width_ft: s.shelterWidthFt ? Number(s.shelterWidthFt) : null,
    shelter_height_ft: s.shelterHeightFt ? Number(s.shelterHeightFt) : null,
    needs_power: s.needsPower ?? false,
    needs_pumping: s.needsPumping ?? false,
    shelter_description: s.shelterDescription ?? null,
    max_occupants: s.maxOccupants ?? 1,
    rv_dues_paid:
      !shelterScope.eventId && (s.shelterType === "rv" || s.shelterType === "trailer") && s.ownerUserId
        ? (rvDuesMap.get(s.ownerUserId) ?? false)
        : null,
    owner_name: s.ownerName || "Unknown",
    members: assignmentsByShelter.get(s.id) ?? [],
  }));

  // Keyed by scope: switching events remounts the table, so no edit from event A survives into B.
  return (
    <div key={token} className="space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <h1 className="font-bold text-2xl">Shelters</h1>
          {readOnly && <Badge tone="neutral">Archived · read-only</Badge>}
        </div>
        <Button asChild variant="primary" size="sm">
          <Link href="/admin/shelters/map">
            <MapIcon className="mr-2 h-4 w-4" aria-hidden="true" />
            Placement Map
          </Link>
        </Button>
      </div>
      <Card noPadding>
        <SheltersTable
          shelters={transformedShelters}
          actions={
            readOnly
              ? undefined
              : {
                  updateShelter: updateShelter.bind(null, token),
                  approveShelterAssignment: approveShelterAssignment.bind(null, token),
                  removeShelterAssignment: removeShelterAssignment.bind(null, token),
                  adminDeleteShelter: adminDeleteShelter.bind(null, token),
                }
          }
        />
      </Card>
    </div>
  );
}
