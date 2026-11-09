import Link from "next/link";

import { dbAdmin } from "@playa-os/db/client";
import { profiles, shelterAssignments, shelters } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { checkShelterGate } from "@playa-os/portal-data/gates";
import { fetchGateCheckInput } from "@playa-os/portal-data/gates/server";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { Card } from "@playaos/ui-kit";
import { and, desc, eq, inArray } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { AlertTriangle, Mail } from "lucide-react";

import { MemberScopeUnavailable } from "@/components/member-scope-unavailable";
import { CreateShelterForm, type CreateShelterFormActions } from "@/components/shelters/create-shelter-form";
import { PendingInviteCard } from "@/components/shelters/pending-invite-card";
import { ShelterCard, type ShelterCardActions } from "@/components/shelters/shelter-card";
import { requireEventFeatureInScope } from "@/lib/event-features";
import { getRequestEventScope } from "@/lib/request-event-scope";
import { toResolvedReadScope } from "@/lib/resolved-read-scope";

import {
  createShelter,
  deleteShelter,
  getShelterInviteCandidates,
  inviteToShelter,
  joinShelter,
  leaveShelter,
  respondToInvite,
  updateShelter,
} from "./actions";

export default async function MemberShelterPage() {
  const { profileId, orgId, role } = await requireOrgContext();
  // ADR-132 (playa-0i3qp.11.4.8): shelters are event-only. Several published events this year ask
  // the member to choose; an unknown event is a 404; the annual path has no shelters.
  const scope = await getRequestEventScope({ orgId, profileId, role }, "read_member_event", {
    allowEvent: (event) => event.status === "published",
  });
  // Guard the event the page resolved, which can be the year's only event with no selection made.
  await requireEventFeatureInScope("ShelterManagement", orgId, scope.kind === "event" ? scope.event.id : null);
  if (scope.kind === "event_required" || scope.kind === "event_not_found") {
    return (
      <div className="container space-y-6 py-6">
        <h1 className="font-bold text-2xl">Shelter</h1>
        <MemberScopeUnavailable scope={scope} action="/member/shelter" />
      </div>
    );
  }
  if (scope.kind !== "event") {
    return <div className="container py-6">Select an event to manage shelters.</div>;
  }
  const selectedEvent = scope.event;

  // Check if user has an assignment in the current year shelter
  let myShelterId: string | null = null;
  try {
    const myAssignmentRow = await dbAdmin
      .select({ shelterId: shelterAssignments.shelterId })
      .from(shelterAssignments)
      .leftJoin(shelters, eq(shelterAssignments.shelterId, shelters.id))
      .where(
        and(
          eq(shelterAssignments.userId, profileId),
          eq(shelterAssignments.orgId, orgId),
          eq(shelters.eventId, selectedEvent.id),
        ),
      )
      .limit(1)
      .then((rows) => rows[0] ?? null);
    myShelterId = myAssignmentRow?.shelterId ?? null;
  } catch (err) {
    logError(err, { action: "memberShelterPage.myAssignment", userId: profileId });
  }

  // Get all available shelters to join for the current year
  const sheltersData = await dbAdmin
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
    .where(and(eq(shelters.eventId, selectedEvent.id), eq(shelters.orgId, orgId)))
    .orderBy(desc(shelters.createdAt));

  const shelterIds = sheltersData.map((s) => s.id);

  const allAssignmentsData =
    shelterIds.length > 0
      ? await dbAdmin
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
    assignmentsByShelter.get(a.shelterId)?.push(a);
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
  const pendingInvitesRaw = await dbAdmin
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
      and(
        eq(shelterAssignments.userId, profileId),
        eq(shelterAssignments.status, "invited"),
        eq(shelterAssignments.orgId, orgId),
        eq(shelterAssignments.eventId, selectedEvent.id),
      ),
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
  // Bind the rendered event: writes must not reread the shared preference another tab can change.
  const renderedEventId = selectedEvent.id;
  const shelterActions: ShelterCardActions = {
    join: joinShelter.bind(null, renderedEventId),
    leave: leaveShelter.bind(null, renderedEventId),
    update: updateShelter.bind(null, renderedEventId),
    delete: deleteShelter.bind(null, renderedEventId),
    invite: {
      invite: inviteToShelter.bind(null, renderedEventId),
      getCandidates: getShelterInviteCandidates.bind(null, renderedEventId),
    },
  };

  // Actions passed to CreateShelterForm
  const createShelterActions: CreateShelterFormActions = {
    create: createShelter.bind(null, renderedEventId),
  };

  // Check shelter gate for RV owners (uses centralized gate logic)
  const gateInput = await fetchGateCheckInput(profileId, orgId, toResolvedReadScope(scope));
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
        <Card title="Shelter Invitations" actions={<Mail className="h-5 w-5" />}>
          <div className="space-y-3">
            {pendingInvitesRaw.map((invite) => (
              <PendingInviteCard
                key={invite.id}
                assignmentId={invite.id}
                shelterName={invite.shelterName || `${invite.ownerProfileName}'s Shelter`}
                shelterType={invite.shelterType ?? "tent"}
                ownerName={invite.ownerProfileName || "Unknown"}
                respond={respondToInvite.bind(null, renderedEventId)}
              />
            ))}
          </div>
        </Card>
      )}

      {myAssignmentShelterTransformed ? (
        <Card title="Your Shelter">
          <ShelterCard
            shelter={myAssignmentShelterTransformed}
            currentMemberId={profileId}
            mode="view"
            actions={shelterActions}
          />
        </Card>
      ) : (
        <div className="grid gap-6 md:grid-cols-2">
          <Card title="Create Your Own Shelter">
            <CreateShelterForm actions={createShelterActions} />
          </Card>
          <Card title="Or Join an Existing Shelter">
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
          </Card>
        </div>
      )}
    </div>
  );
}
