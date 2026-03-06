import Link from "next/link";

import { and, desc, eq, inArray } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { AlertTriangle, Mail } from "lucide-react";

import { searchMembers } from "@/app/(portal)/member/profile/actions";
import { CreateShelterForm, type CreateShelterFormActions } from "@/components/shelters/create-shelter-form";
import { PendingInviteCard } from "@/components/shelters/pending-invite-card";
import { ShelterCard, type ShelterCardActions } from "@/components/shelters/shelter-card";
import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { profiles, shelterAssignments, shelters } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";
import { checkShelterGate } from "@/lib/gates";
import { fetchGateCheckInput } from "@/lib/gates/server";
import { createClient } from "@/lib/supabase/server";

import {
  createShelter,
  deleteShelter,
  inviteToShelter,
  joinShelter,
  leaveShelter,
  respondToInvite,
  updateShelter,
} from "./actions";

export default async function MemberShelterPage() {
  const { profileId, orgId } = await requireOrgContext();

  // Profile id = auth user id
  const year = new Date().getFullYear();

  // Check if user has an assignment in the current year shelter
  let myShelterId: string | null = null;
  try {
    const myAssignmentRow = await db
      .select({ shelterId: shelterAssignments.shelterId })
      .from(shelterAssignments)
      .leftJoin(shelters, eq(shelterAssignments.shelterId, shelters.id))
      .where(and(eq(shelterAssignments.userId, profileId), eq(shelterAssignments.orgId, orgId), eq(shelters.year, year)))
      .limit(1)
      .then((rows) => rows[0] ?? null);
    myShelterId = myAssignmentRow?.shelterId ?? null;
  } catch (err) {
    logError(err, { action: "memberShelterPage.myAssignment", userId: profileId });
  }

  // Get all available shelters to join for the current year
  const sheltersData = await db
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
      createdAt: shelters.createdAt,
    })
    .from(shelters)
    .where(and(eq(shelters.year, year), eq(shelters.orgId, orgId)))
    .orderBy(desc(shelters.createdAt));

  const shelterIds = sheltersData.map((s) => s.id);

  const allAssignmentsData =
    shelterIds.length > 0
      ? await db
          .select({
            id: shelterAssignments.id,
            shelterId: shelterAssignments.shelterId,
            isOwner: shelterAssignments.isOwner,
            status: shelterAssignments.status,
            profileId: profiles.id,
            profileName: profiles.name,
          })
          .from(shelterAssignments)
          .leftJoin(profiles, eq(shelterAssignments.userId, profiles.id))
          .where(inArray(shelterAssignments.shelterId, shelterIds))
      : [];

  const assignmentsByShelter = new Map<string, typeof allAssignmentsData>();
  for (const a of allAssignmentsData) {
    if (!assignmentsByShelter.has(a.shelterId)) assignmentsByShelter.set(a.shelterId, []);
    assignmentsByShelter.get(a.shelterId)!.push(a);
  }

  const availableSheltersRaw = sheltersData.map((s) => ({
    ...s,
    shelterAssignments: (assignmentsByShelter.get(s.id) ?? []).map((a) => ({
      id: a.id,
      isOwner: a.isOwner,
      status: a.status,
      profile: a.profileId ? { id: a.profileId, name: a.profileName } : null,
    })),
  }));

  // Get pending invitations for this user (status = 'invited')
  const ownerProfiles = alias(profiles, "owner_profile");
  const pendingInvitesRaw = await db
    .select({
      id: shelterAssignments.id,
      shelterName: shelters.name,
      shelterType: shelters.shelterType,
      ownerProfileName: ownerProfiles.name,
    })
    .from(shelterAssignments)
    .leftJoin(shelters, eq(shelterAssignments.shelterId, shelters.id))
    .leftJoin(ownerProfiles, eq(shelters.ownerUserId, ownerProfiles.id))
    .where(
      and(eq(shelterAssignments.userId, profileId), eq(shelterAssignments.status, "invited"), eq(shelterAssignments.orgId, orgId)),
    );

  // Transform shelter data for cards
  const transformShelter = (s: (typeof availableSheltersRaw)[number]) => ({
    id: s.id,
    name: s.name,
    shelter_type: s.shelterType ?? "tent",
    rv_length_ft: s.rvLengthFt,
    rv_amperage: s.rvAmperage,
    shelter_length_ft: s.shelterLengthFt ? Number(s.shelterLengthFt) : null,
    shelter_width_ft: s.shelterWidthFt ? Number(s.shelterWidthFt) : null,
    shelter_height_ft: s.shelterHeightFt ? Number(s.shelterHeightFt) : null,
    needs_power: s.needsPower,
    needs_pumping: s.needsPumping,
    shelter_description: s.shelterDescription,
    max_occupants: s.maxOccupants ?? 1,
    members: s.shelterAssignments.map((a) => ({
      id: a.profile?.id ?? "",
      name: a.profile?.name ?? "Unknown",
      is_owner: a.isOwner ?? false,
      assignment_id: a.id,
      status: a.status ?? "confirmed",
    })),
  });

  // Actions passed to ShelterCard components
  const shelterActions: ShelterCardActions = {
    join: joinShelter,
    leave: leaveShelter,
    update: updateShelter,
    delete: deleteShelter,
    invite: {
      invite: inviteToShelter,
      searchMembers,
    },
  };

  // Actions passed to CreateShelterForm
  const createShelterActions: CreateShelterFormActions = {
    create: createShelter,
  };

  // Check shelter gate for RV owners (uses centralized gate logic - still uses supabase client)
  const supabase = await createClient();
  const gateInput = await fetchGateCheckInput(supabase, profileId);
  const shelterGate = checkShelterGate(gateInput);

  const hasRvRequirements = shelterGate.status === "locked" && shelterGate.requirements.length > 0;

  // Find the user's current shelter from available shelters list (for the ShelterCard)
  const myAssignmentShelter = myShelterId ? (availableSheltersRaw.find((s) => s.id === myShelterId) ?? null) : null;
  const myAssignmentShelterTransformed = myAssignmentShelter ? transformShelter(myAssignmentShelter) : null;

  return (
    <div className="container space-y-8 py-6">
      <h1 className="font-bold text-2xl">Shelter</h1>

      {/* RV Requirements Warning */}
      {hasRvRequirements && (
        <div role="alert" className="alert alert-error">
          <AlertTriangle className="h-4 w-4" />
          <div>
            <h3 className="font-bold">RV Requirements Incomplete</h3>
            <div className="text-sm">
              <p className="mb-2">Complete these requirements before your RV can be placed:</p>
              <ul className="list-inside list-disc space-y-1">
                {shelterGate.requirements
                  .filter((r) => r.status !== "complete")
                  .map((r) => (
                    <li key={r.id}>
                      {r.label}
                      {r.actionUrl && (
                        <>
                          {" — "}
                          <Link href={r.actionUrl} className="underline">
                            {r.actionLabel}
                          </Link>
                        </>
                      )}
                    </li>
                  ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* Pending Invitations */}
      {pendingInvitesRaw.length > 0 && (
        <div className="space-y-3">
          <h2 className="flex items-center gap-2 font-semibold text-lg">
            <Mail className="h-5 w-5" />
            Shelter Invitations
          </h2>
          {pendingInvitesRaw.map((invite) => (
            <PendingInviteCard
              key={invite.id}
              assignmentId={invite.id}
              shelterName={invite.shelterName || `${invite.ownerProfileName}'s Shelter`}
              shelterType={invite.shelterType ?? "tent"}
              ownerName={invite.ownerProfileName || "Unknown"}
              respond={respondToInvite}
            />
          ))}
        </div>
      )}

      {myAssignmentShelterTransformed ? (
        <div className="space-y-4">
          <h2 className="font-semibold text-lg">Your Shelter</h2>
          <ShelterCard
            shelter={myAssignmentShelterTransformed}
            currentMemberId={profileId}
            mode="view"
            actions={shelterActions}
          />
        </div>
      ) : (
        <div className="grid gap-6 md:grid-cols-2">
          <div>
            <h2 className="mb-4 font-semibold text-lg">Create Your Own Shelter</h2>
            <CreateShelterForm actions={createShelterActions} />
          </div>
          <div>
            <h2 className="mb-4 font-semibold text-lg">Or Join an Existing Shelter</h2>
            <div className="space-y-4">
              {availableSheltersRaw.map((s) => (
                <ShelterCard
                  key={s.id}
                  shelter={transformShelter(s)}
                  currentMemberId={profileId}
                  mode="join"
                  actions={shelterActions}
                />
              ))}
              {!availableSheltersRaw.length && <p className="text-base-content/60">No shelters available yet.</p>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
