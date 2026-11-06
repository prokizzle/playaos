import Link from "next/link";

import { dbAdmin } from "@playa-os/db/client";
import { memberDuesStatus, profiles, shelterAssignments, shelters } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { SheltersTable } from "@playa-os/portal-ui/admin/shelters-table";
import { Button, Card } from "@playaos/ui-kit";
import { and, desc, eq, inArray } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Map as MapIcon } from "lucide-react";

import { requireEventFeature } from "@/lib/event-features";

import { adminDeleteShelter, approveShelterAssignment, removeShelterAssignment, updateShelter } from "./actions";
export default async function AdminSheltersPage() {
  // V2: admin entry-gate (was requireOrgContext).
  const { orgId } = await requireAdminContext();
  await requireEventFeature("ShelterManagement", "admin");

  // V3: derive year from camp's active year, not server clock.
  const activeYear = await getActiveYear(orgId);
  if (!activeYear) {
    return (
      <div className="space-y-6">
        <h1 className="font-bold text-2xl">Shelters</h1>
        <Card>
          <p className="text-base-content/60">No active camp year — set one in Bookkeeping to enable shelters.</p>
        </Card>
      </div>
    );
  }
  const year = activeYear.year;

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
    .where(and(eq(shelters.year, year), eq(shelters.orgId, orgId)))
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
          .where(and(eq(shelterAssignments.orgId, orgId), inArray(shelterAssignments.shelterId, shelterIds)))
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

  const duesStatusRows = await dbAdmin
    .select({
      userId: memberDuesStatus.userId,
      hasPaidRvDues: memberDuesStatus.hasPaidRvDues,
      ownsRvShelter: memberDuesStatus.ownsRvShelter,
    })
    .from(memberDuesStatus)
    .where(and(eq(memberDuesStatus.orgId, orgId), eq(memberDuesStatus.year, year)));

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
      (s.shelterType === "rv" || s.shelterType === "trailer") && s.ownerUserId
        ? (rvDuesMap.get(s.ownerUserId) ?? false)
        : null,
    owner_name: s.ownerName || "Unknown",
    members: assignmentsByShelter.get(s.id) ?? [],
  }));

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="font-bold text-2xl">Shelters</h1>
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
          actions={{
            updateShelter,
            approveShelterAssignment,
            removeShelterAssignment,
            adminDeleteShelter,
          }}
        />
      </Card>
    </div>
  );
}
