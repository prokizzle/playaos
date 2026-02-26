import Link from "next/link";
import { redirect } from "next/navigation";

import { AlertTriangle, Mail } from "lucide-react";

import { searchMembers } from "@/app/(portal)/member/profile/actions";
import { CreateShelterForm, type CreateShelterFormActions } from "@/components/shelters/create-shelter-form";
import { PendingInviteCard } from "@/components/shelters/pending-invite-card";
import { ShelterCard, type ShelterCardActions } from "@/components/shelters/shelter-card";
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
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // Profile id = auth user id
  const year = new Date().getFullYear();

  // Get user's current shelter assignment for this year
  const { data: myAssignment, error: myAssignmentError } = await supabase
    .from("shelter_assignments")
    .select(`
      id,
      is_owner,
      shelter:shelters!inner(
        id,
        name,
        shelter_type,
        rv_length_ft,
        rv_amperage,
        shelter_length_ft,
        shelter_width_ft,
        shelter_height_ft,
        needs_power,
        needs_pumping,
        shelter_description,
        max_occupants,
        shelter_assignments(
          id,
          is_owner,
          status,
          profile:profiles!shelter_assignments_user_id_fkey(id, name)
        )
      )
    `)
    .eq("user_id", user.id)
    .eq("shelter.year", year)
    .maybeSingle();

  if (myAssignmentError) {
    logError(myAssignmentError, { action: "memberShelterPage.myAssignment", userId: user.id });
  }

  // Get available shelters to join
  const { data: availableShelters } = await supabase
    .from("shelters")
    .select(`
      id,
      name,
      shelter_type,
      rv_length_ft,
      rv_amperage,
      shelter_length_ft,
      shelter_width_ft,
      shelter_height_ft,
      needs_power,
      needs_pumping,
      shelter_description,
      max_occupants,
      shelter_assignments(
        id,
        is_owner,
        profile:profiles!shelter_assignments_user_id_fkey(id, name)
      )
    `)
    .eq("year", year)
    .order("created_at", { ascending: false });

  // Transform shelter data for cards
  interface ShelterData {
    id: string;
    name: string | null;
    shelter_type: string | null;
    rv_length_ft: number | null;
    rv_amperage: number | null;
    shelter_length_ft: number | null;
    shelter_width_ft: number | null;
    shelter_height_ft: number | null;
    needs_power: boolean | null;
    needs_pumping: boolean | null;
    shelter_description: string | null;
    max_occupants: number | null;
    shelter_assignments: Array<{
      id: string;
      is_owner: boolean | null;
      status?: string | null;
      profile: { id: string; name: string | null } | null;
    }>;
  }
  const transformShelter = (s: ShelterData) => ({
    id: s.id,
    name: s.name,
    shelter_type: s.shelter_type ?? "tent",
    rv_length_ft: s.rv_length_ft,
    rv_amperage: s.rv_amperage,
    shelter_length_ft: s.shelter_length_ft,
    shelter_width_ft: s.shelter_width_ft,
    shelter_height_ft: s.shelter_height_ft,
    needs_power: s.needs_power,
    needs_pumping: s.needs_pumping,
    shelter_description: s.shelter_description,
    max_occupants: s.max_occupants ?? 1,
    members: s.shelter_assignments.map((a) => ({
      id: a.profile?.id ?? "",
      name: a.profile?.name ?? "Unknown",
      is_owner: a.is_owner ?? false,
      assignment_id: a.id,
      status: a.status ?? "confirmed",
    })),
  });

  // Get pending invitations for this user (invitations TO them, not FROM them)
  const { data: pendingInvites } = await supabase
    .from("shelter_assignments")
    .select(`
      id,
      shelter:shelters(
        id,
        name,
        shelter_type,
        max_occupants,
        owner:profiles!shelters_owner_user_id_fkey(name)
      )
    `)
    .eq("user_id", user.id)
    .eq("status", "invited");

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

  // Check shelter gate for RV owners (uses centralized gate logic)
  const gateInput = await fetchGateCheckInput(supabase, user.id);
  const shelterGate = checkShelterGate(gateInput);

  const hasRvRequirements = shelterGate.status === "locked" && shelterGate.requirements.length > 0;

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
      {(pendingInvites?.length ?? 0) > 0 && (
        <div className="space-y-3">
          <h2 className="flex items-center gap-2 font-semibold text-lg">
            <Mail className="h-5 w-5" />
            Shelter Invitations
          </h2>
          {pendingInvites?.map((invite) => {
            const shelter = invite.shelter as {
              id: string;
              name: string | null;
              shelter_type: string;
              max_occupants: number;
              owner: { name: string | null } | null;
            } | null;
            if (!shelter) return null;
            return (
              <PendingInviteCard
                key={invite.id}
                assignmentId={invite.id}
                shelterName={shelter.name || `${shelter.owner?.name}'s Shelter`}
                shelterType={shelter.shelter_type}
                ownerName={shelter.owner?.name || "Unknown"}
                respond={respondToInvite}
              />
            );
          })}
        </div>
      )}

      {myAssignment?.shelter ? (
        <div className="space-y-4">
          <h2 className="font-semibold text-lg">Your Shelter</h2>
          <ShelterCard
            shelter={transformShelter(myAssignment.shelter)}
            currentMemberId={user.id}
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
              {availableShelters?.map((s) => (
                <ShelterCard
                  key={s.id}
                  shelter={transformShelter(s)}
                  currentMemberId={user.id}
                  mode="join"
                  actions={shelterActions}
                />
              ))}
              {!availableShelters?.length && <p className="text-base-content/60">No shelters available yet.</p>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
