import Link from "next/link";

import { and, desc, eq, inArray } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Map as MapIcon } from "lucide-react";

import { SheltersTable } from "@/components/admin/shelters-table";
import { SectionCard } from "@/components/ui/section-card";
import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { memberDuesStatus, profiles, shelterAssignments, shelters } from "@/lib/drizzle/schema/schema";

export default async function AdminSheltersPage() {
  const { orgId } = await requireOrgContext();
  const year = new Date().getFullYear();

  // Fetch shelters with owner name using explicit join to avoid TypeScript recursion
  const ownerProfiles = alias(profiles, "owner_profiles");

  const shelterRows = await db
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
    .leftJoin(ownerProfiles, eq(shelters.ownerUserId, ownerProfiles.id))
    .where(and(eq(shelters.year, year), eq(shelters.orgId, orgId)))
    .orderBy(desc(shelters.createdAt));

  const shelterIds = shelterRows.map((s) => s.id);

  // Fetch shelter assignments with occupant profile info
  const assignmentRows =
    shelterIds.length > 0
      ? await db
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
          .leftJoin(profiles, eq(shelterAssignments.userId, profiles.id))
          .where(inArray(shelterAssignments.shelterId, shelterIds))
      : [];

  // Group assignments by shelterId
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

  // Fetch RV dues payment status for shelter owners
  const duesStatusRows = await db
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
      s.shelterType === "rv" || s.shelterType === "trailer" ? (rvDuesMap.get(s.ownerUserId) ?? false) : null,
    owner_name: s.ownerName || "Unknown",
    members: assignmentsByShelter.get(s.id) ?? [],
  }));

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="font-bold text-2xl">Shelters</h1>
        <Link href="/admin/shelters/map" className="btn btn-primary btn-sm">
          <MapIcon className="mr-2 h-4 w-4" />
          Placement Map
        </Link>
      </div>
      <SectionCard noPadding>
        <SheltersTable shelters={transformedShelters} />
      </SectionCard>
    </div>
  );
}
