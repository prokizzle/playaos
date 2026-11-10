import type { PlayaOSClient } from "@playaos/api-client";

import { assertValidShelterType } from "@/lib/contracts/shelters";
import { ConflictError, ValidationError } from "@/lib/errors";
import { getGravatarUrl } from "@/lib/gravatar";
import { formatFirstNameLastInitial, type ShelterInviteCandidate } from "@/lib/shelters/invite-candidates";
import { createClient } from "@/lib/supabase/server";

import type { PlayaosBackend } from "../flag";
import { listShelterInviteCandidatesLegacy } from "./member-shelter-candidates-legacy";
import { requestJoinLegacy } from "./member-shelter-join-legacy";
import {
  createMemberShelterLegacy,
  deleteMemberShelterLegacy,
  updateMemberShelterLegacy,
} from "./member-shelter-owner-legacy";
import { type MemberShelterPageData, memberShelterPage } from "./member-shelter-page";
import {
  pendingPayerRequestsLegacy,
  requestPayerLegacy,
  resolvePayerRequestsLegacy,
} from "./member-shelter-payer-legacy";
import { searchMembersLegacy, searchSheltersLegacy } from "./member-shelter-search-legacy";
import { createWizardRvShelterLegacy, createWizardShelterLegacy } from "./member-shelter-wizard-legacy";

export interface WizardShelterInput {
  name: string;
  shelter_type: string;
  max_occupants: number;
  hasSpaceForOthers?: boolean;
}
export interface WizardRvShelterInput {
  name: string;
  rv_length_ft: number;
  rv_amperage: 30 | 50;
  max_occupants: number;
  rv_dues_payer_user_id: string | null;
  mate_user_ids: string[];
  hasSpaceForOthers?: boolean;
  askingPrice?: number | null;
}

export interface MemberShelterCreate {
  /** Sent only when `eventId` is absent: an event's scope wins (ADR-132). */
  year: number;
  /** The mobile app's chosen event (playa-0i3qp.11.83). */
  eventId?: string;
  name: string;
  shelterType: string;
  maxOccupants: number;
  rvLengthFt: number | null;
  rvAmperage: number | null;
  shelterLengthFt: number | null;
  shelterWidthFt: number | null;
  shelterHeightFt: number | null;
  needsPower: boolean;
  needsPumping: boolean;
  shelterDescription: string | null;
}
export interface MemberShelterUpdate {
  name?: string | null;
  max_occupants?: number;
  rv_length_ft?: number | null;
  rv_amperage?: number | null;
  shelter_length_ft?: number | null;
  shelter_width_ft?: number | null;
  shelter_height_ft?: number | null;
  needs_power?: boolean;
  needs_pumping?: boolean;
  shelter_description?: string | null;
}

export interface MemberShelterOperations {
  inviteCandidates(userId: string, shelterId: string): Promise<ShelterInviteCandidate[]>;
  searchMembers(userId: string, query: string): Promise<Array<{ id: string; name: string }>>;

  search(
    query: string,
    year: number,
  ): Promise<
    Array<{ id: string; name: string; shelter_type: string; owner_name: string | null; current_occupants: number }>
  >;

  /** `eventId`, when sent, scopes the page instead of `year` (playa-0i3qp.11.83). */
  getMemberPage(userId: string, year: number, eventId?: string): Promise<MemberShelterPageData>;
  requestJoin(userId: string, shelterId: string): Promise<void>;
  createWizardShelter(userId: string, input: WizardShelterInput, year: number): Promise<{ shareUrl: string | null }>;
  createWizardRvShelter(
    userId: string,
    input: WizardRvShelterInput,
    year: number,
  ): Promise<{ shareUrl: string | null; shelterId: string }>;

  create(userId: string, input: MemberShelterCreate): Promise<{ shelterId: string }>;
  update(userId: string, shelterId: string, input: MemberShelterUpdate): Promise<void>;
  /** Without `eventId` only annual shelters match (ADR-132). */
  delete(userId: string, shelterId: string, eventId?: string): Promise<{ shelterType: string }>;

  requestPayer(userId: string, payerUserId: string, year: number): Promise<{ existingShelterId: string | null }>;
  pendingPayerRequests(
    userId: string,
    year: number,
  ): Promise<Array<{ assignmentId: string; userId: string; name: string }>>;
  resolvePayerRequests(
    userId: string,
    shelterId: string,
    decisions: Array<{ assignmentId: string; approved: boolean }>,
  ): Promise<void>;

  join(userId: string, shelterId: string): Promise<void>;
  leave(userId: string, assignmentId: string): Promise<void>;
  invite(userId: string, shelterId: string, inviteeUserId: string): Promise<void>;
  respond(userId: string, assignmentId: string, accept: boolean): Promise<void>;
}

function apiAmperage(value: number | null | undefined): 30 | 50 | null | undefined {
  if (value === undefined || value === null || value === 30 || value === 50) return value;
  throw new ValidationError("RV amperage must be 30 or 50");
}

export function buildMemberShelterOperations(
  getClient: () => PlayaOSClient,
  backend: PlayaosBackend,
): MemberShelterOperations {
  if (backend === "playaos")
    return {
      async inviteCandidates(_userId, shelterId) {
        const result = await getClient().shelters.inviteCandidates(shelterId);
        return result.data.map((member) => ({
          id: member.id,
          firstName: member.firstName ?? "",
          lastName: member.lastName ?? "",
          displayName: formatFirstNameLastInitial(member.firstName, member.lastName, member.name),
          email: member.email ?? "",
          photoUrl: member.profilePhotoPath,
          gravatarUrl: getGravatarUrl(member.email, 64),
        }));
      },
      async searchMembers(_userId, query) {
        return (await getClient().shelters.searchMembers({ q: query })).data.map((member) => ({
          ...member,
          name: member.name ?? "",
        }));
      },
      async search(query, year) {
        const page = await getClient().shelters.memberPage({ year });
        return page.availableShelters
          .filter((shelter) => (shelter.name ?? "").toLowerCase().includes(query.toLowerCase()))
          .slice(0, 10)
          .map((shelter) => ({
            id: shelter.id,
            name: shelter.name ?? "",
            shelter_type: shelter.shelterType,
            owner_name: shelter.members.find((member) => member.isOwner)?.name ?? null,
            current_occupants: shelter.members.length,
          }));
      },
      getMemberPage: memberShelterPage(getClient, backend),
      async requestJoin(_userId, shelterId) {
        await getClient().shelters.requestJoin(shelterId);
      },
      async createWizardShelter(_userId, input, year) {
        assertValidShelterType(input.shelter_type);
        const result = await getClient().shelters.createForMember({
          name: input.name,
          shelterType: input.shelter_type,
          maxOccupants: input.max_occupants,
          year,
          completeWizard: true,
          hasSpaceForOthers: input.hasSpaceForOthers,
        });
        return { shareUrl: result.shareUrl ?? null };
      },
      async createWizardRvShelter(_userId, input, year) {
        const result = await getClient().shelters.createForMember({
          name: input.name,
          shelterType: "rv",
          maxOccupants: input.max_occupants,
          rvLengthFt: input.rv_length_ft,
          rvAmperage: input.rv_amperage,
          payerUserId: input.rv_dues_payer_user_id,
          mateUserIds: input.mate_user_ids,
          year,
          completeWizard: true,
          hasSpaceForOthers: input.hasSpaceForOthers,
          askingPrice: input.askingPrice,
        });
        return { shelterId: result.shelterId, shareUrl: result.shareUrl ?? null };
      },
      async create(_userId, { year, eventId, ...input }) {
        assertValidShelterType(input.shelterType);
        return getClient().shelters.createForMember({
          ...input,
          ...(eventId ? { eventId } : { year }),
          shelterType: input.shelterType,
          rvAmperage: apiAmperage(input.rvAmperage),
        });
      },
      async update(_userId, shelterId, input) {
        await getClient().shelters.updateForMember(shelterId, {
          name: input.name,
          maxOccupants: input.max_occupants,
          rvLengthFt: input.rv_length_ft,
          rvAmperage: apiAmperage(input.rv_amperage),
          shelterLengthFt: input.shelter_length_ft,
          shelterWidthFt: input.shelter_width_ft,
          shelterHeightFt: input.shelter_height_ft,
          needsPower: input.needs_power,
          needsPumping: input.needs_pumping,
          shelterDescription: input.shelter_description,
        });
      },
      delete: (_userId, shelterId, eventId) =>
        getClient().shelters.deleteForMember(shelterId, eventId ? { eventId } : undefined),
      requestPayer: (_userId, payerUserId, year) => getClient().shelters.requestPayer({ payerUserId, year }),
      async pendingPayerRequests(_userId, year) {
        return (await getClient().shelters.pendingPayerRequests({ year })).data;
      },
      async resolvePayerRequests(_userId, shelterId, decisions) {
        await getClient().shelters.resolvePayerRequests({ shelterId, decisions });
      },
      async join(_userId: string, shelterId: string) {
        await getClient().shelters.join(shelterId);
      },
      async leave(_userId: string, assignmentId: string) {
        await getClient().shelters.leave(assignmentId);
      },
      async invite(_userId: string, shelterId: string, inviteeUserId: string) {
        await getClient().shelters.invite(shelterId, inviteeUserId);
      },
      async respond(_userId: string, assignmentId: string, accept: boolean) {
        await getClient().shelters.respond(assignmentId, accept);
      },
    };
  return {
    inviteCandidates: listShelterInviteCandidatesLegacy,
    searchMembers: searchMembersLegacy,
    search: searchSheltersLegacy,
    getMemberPage: memberShelterPage(getClient, backend),
    requestJoin: requestJoinLegacy,
    createWizardShelter: createWizardShelterLegacy,
    createWizardRvShelter: createWizardRvShelterLegacy,
    create: createMemberShelterLegacy,
    update: updateMemberShelterLegacy,
    delete: deleteMemberShelterLegacy,
    requestPayer: requestPayerLegacy,
    pendingPayerRequests: pendingPayerRequestsLegacy,
    resolvePayerRequests: resolvePayerRequestsLegacy,
    async join(userId: string, shelterId: string) {
      const supabase = await createClient();

      // Check shelter capacity
      const { data: shelter } = await supabase
        .from("shelters")
        .select(`
        id,
        max_occupants,
        shelter_assignments(count)
      `)
        .eq("id", shelterId)
        .single();

      if (!shelter) throw new ConflictError("Shelter not found");

      const currentOccupants = shelter.shelter_assignments?.[0]?.count || 0;
      const maxOccupants = shelter.max_occupants ?? 1;
      if (currentOccupants >= maxOccupants) {
        throw new ConflictError("Shelter is at capacity");
      }

      // Check if already assigned
      const { data: existing } = await supabase
        .from("shelter_assignments")
        .select("id")
        .eq("shelter_id", shelterId)
        .eq("user_id", userId)
        .single();

      if (existing) {
        throw new ConflictError("Already assigned to this shelter");
      }

      const { error } = await supabase.from("shelter_assignments").insert({
        shelter_id: shelterId,
        user_id: userId,
        is_owner: false,
        status: "pending",
      });

      if (error) throw new Error(error.message);
    },
    async leave(userId: string, assignmentId: string) {
      const supabase = await createClient();

      // Check assignment belongs to user and isn't owner
      const { data: assignment } = await supabase
        .from("shelter_assignments")
        .select("id, is_owner")
        .eq("id", assignmentId)
        .eq("user_id", userId)
        .single();

      if (!assignment) throw new ConflictError("Assignment not found");
      if (assignment.is_owner) throw new ConflictError("Owners cannot leave their shelter");

      const { error } = await supabase.from("shelter_assignments").delete().eq("id", assignmentId);

      if (error) throw new Error(error.message);
    },
    async invite(userId: string, shelterId: string, inviteeUserId: string) {
      const supabase = await createClient();

      // Verify caller owns this shelter
      const { data: shelter } = await supabase
        .from("shelters")
        .select(`
          id,
          owner_user_id,
          max_occupants,
          shelter_assignments(count)
        `)
        .eq("id", shelterId)
        .single();

      if (!shelter) throw new ConflictError("Shelter not found");
      if (shelter.owner_user_id !== userId) throw new ConflictError("Only the shelter owner can send invitations");

      // Check capacity
      const currentOccupants = shelter.shelter_assignments?.[0]?.count || 0;
      if (currentOccupants >= (shelter.max_occupants ?? 1)) {
        throw new ConflictError("Shelter is at capacity");
      }

      // Check if invitee is already assigned or invited
      const { data: existing } = await supabase
        .from("shelter_assignments")
        .select("id, status")
        .eq("shelter_id", shelterId)
        .eq("user_id", inviteeUserId)
        .single();

      if (existing) {
        throw new ConflictError(existing.status === "invited" ? "Already invited" : "Already assigned to this shelter");
      }

      // invited_by not yet in generated types — use raw insert
      const { error } = await (
        supabase.from("shelter_assignments") as unknown as {
          insert: (data: Record<string, unknown>) => Promise<{ error: { message: string } | null }>;
        }
      ).insert({
        shelter_id: shelterId,
        user_id: inviteeUserId,
        is_owner: false,
        status: "invited",
        invited_by: userId,
      });

      if (error) throw new Error(error.message);
    },
    async respond(userId: string, assignmentId: string, accept: boolean) {
      const supabase = await createClient();

      // Verify assignment belongs to user and is an invitation
      const { data: assignment } = await supabase
        .from("shelter_assignments")
        .select("id, status, user_id")
        .eq("id", assignmentId)
        .eq("user_id", userId)
        .single();

      if (!assignment) throw new ConflictError("Invitation not found");
      if ((assignment as Record<string, unknown>).status !== "invited") {
        throw new ConflictError("This is not a pending invitation");
      }

      if (accept) {
        const { error } = await supabase
          .from("shelter_assignments")
          .update({ status: "confirmed" })
          .eq("id", assignmentId);
        if (error) throw new Error(error.message);
      } else {
        // Decline = delete the assignment
        const { error } = await supabase.from("shelter_assignments").delete().eq("id", assignmentId);
        if (error) throw new Error(error.message);
      }
    },
  };
}
