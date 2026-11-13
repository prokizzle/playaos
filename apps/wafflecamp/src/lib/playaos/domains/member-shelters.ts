import type { PlayaOSClient } from "@playaos/api-client";

import { assertValidShelterType } from "@/lib/contracts/shelters";
import { ConflictError, ValidationError } from "@/lib/errors";
import { getGravatarUrl } from "@/lib/gravatar";
import { formatFirstNameLastInitial, type ShelterInviteCandidate } from "@/lib/shelters/invite-candidates";
import { createClient } from "@/lib/supabase/server";

import type { EventSelectionScope } from "../event-selection";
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
  /** Sent only when `scope` is absent: an event's scope wins (ADR-132). */
  year: number;
  /**
   * The selected event, sent as given (#2509 review, r4560678056): its year too, which an undated
   * event with no camp-year mapping needs. The mobile app's chosen event (playa-0i3qp.11.83).
   */
  scope?: EventSelectionScope;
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
  /**
   * The by-id calls below take the scope of the page that offered the row (#2509 review round 5),
   * sent unchanged: the event and, when the selection has one, its year (r4560678056). The API refuses
   * a row of another event; without a scope the row's own scope applies, as before.
   */
  inviteCandidates(userId: string, shelterId: string, scope?: EventSelectionScope): Promise<ShelterInviteCandidate[]>;
  searchMembers(userId: string, query: string): Promise<Array<{ id: string; name: string }>>;

  /** Each `eventId` below scopes the call to that event, checked against `year` (playa-0i3qp.11.109). */
  search(
    query: string,
    year: number,
    eventId?: string,
  ): Promise<
    Array<{ id: string; name: string; shelter_type: string; owner_name: string | null; current_occupants: number }>
  >;

  /**
   * `scope`, when sent, is the request scope as given; `year` is used only without one, as on main
   * (playa-0i3qp.11.83, #2509 review r4560678056).
   */
  getMemberPage(userId: string, year: number, scope?: EventSelectionScope): Promise<MemberShelterPageData>;
  requestJoin(userId: string, shelterId: string, year?: number, eventId?: string): Promise<void>;
  createWizardShelter(
    userId: string,
    input: WizardShelterInput,
    year: number,
    eventId?: string,
  ): Promise<{ shareUrl: string | null }>;
  createWizardRvShelter(
    userId: string,
    input: WizardRvShelterInput,
    year: number,
    eventId?: string,
  ): Promise<{ shareUrl: string | null; shelterId: string }>;

  create(userId: string, input: MemberShelterCreate): Promise<{ shelterId: string }>;
  /** Without a scope only annual shelters match (ADR-132). */
  update(userId: string, shelterId: string, input: MemberShelterUpdate, scope?: EventSelectionScope): Promise<void>;
  /** Without a scope only annual shelters match (ADR-132). */
  delete(userId: string, shelterId: string, scope?: EventSelectionScope): Promise<{ shelterType: string }>;

  requestPayer(
    userId: string,
    payerUserId: string,
    year: number,
    eventId?: string,
  ): Promise<{ existingShelterId: string | null }>;
  pendingPayerRequests(
    userId: string,
    year: number,
    eventId?: string,
  ): Promise<Array<{ assignmentId: string; userId: string; name: string }>>;
  resolvePayerRequests(
    userId: string,
    shelterId: string,
    decisions: Array<{ assignmentId: string; approved: boolean }>,
    year?: number,
    eventId?: string,
  ): Promise<void>;

  join(userId: string, shelterId: string, scope?: EventSelectionScope): Promise<void>;
  leave(userId: string, assignmentId: string, scope?: EventSelectionScope): Promise<void>;
  invite(userId: string, shelterId: string, inviteeUserId: string, scope?: EventSelectionScope): Promise<void>;
  respond(userId: string, assignmentId: string, accept: boolean, scope?: EventSelectionScope): Promise<void>;
}

function apiAmperage(value: number | null | undefined): 30 | 50 | null | undefined {
  if (value === undefined || value === null || value === 30 || value === 50) return value;
  throw new ValidationError("RV amperage must be 30 or 50");
}

/** The API scope for a year and optional event: the event, checked against its year. */
function shelterScope(year: number, eventId?: string): { year: number; eventId?: string } {
  return eventId ? { eventId, year } : { year };
}

/** As `shelterScope`, or none when the caller has no year (the configured camp year). */
function optionalShelterScope(year?: number, eventId?: string) {
  return year === undefined ? undefined : shelterScope(year, eventId);
}

export function buildMemberShelterOperations(
  getClient: () => PlayaOSClient,
  backend: PlayaosBackend,
): MemberShelterOperations {
  if (backend === "playaos")
    return {
      async inviteCandidates(_userId, shelterId, scope) {
        const result = await getClient().shelters.inviteCandidates(shelterId, scope);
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
      async search(query, year, eventId) {
        const page = await getClient().shelters.memberPage(shelterScope(year, eventId));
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
      async requestJoin(_userId, shelterId, year, eventId) {
        await getClient().shelters.requestJoin(shelterId, optionalShelterScope(year, eventId));
      },
      async createWizardShelter(_userId, input, year, eventId) {
        assertValidShelterType(input.shelter_type);
        const result = await getClient().shelters.createForMember({
          name: input.name,
          shelterType: input.shelter_type,
          maxOccupants: input.max_occupants,
          ...shelterScope(year, eventId),
          completeWizard: true,
          hasSpaceForOthers: input.hasSpaceForOthers,
        });
        return { shareUrl: result.shareUrl ?? null };
      },
      async createWizardRvShelter(_userId, input, year, eventId) {
        const result = await getClient().shelters.createForMember({
          name: input.name,
          shelterType: "rv",
          maxOccupants: input.max_occupants,
          rvLengthFt: input.rv_length_ft,
          rvAmperage: input.rv_amperage,
          payerUserId: input.rv_dues_payer_user_id,
          mateUserIds: input.mate_user_ids,
          ...shelterScope(year, eventId),
          completeWizard: true,
          hasSpaceForOthers: input.hasSpaceForOthers,
          askingPrice: input.askingPrice,
        });
        return { shelterId: result.shelterId, shareUrl: result.shareUrl ?? null };
      },
      async create(_userId, { year, scope, ...input }) {
        assertValidShelterType(input.shelterType);
        return getClient().shelters.createForMember({
          ...input,
          ...(scope ?? { year }),
          shelterType: input.shelterType,
          rvAmperage: apiAmperage(input.rvAmperage),
        });
      },
      async update(_userId, shelterId, input, scope) {
        await getClient().shelters.updateForMember(
          shelterId,
          {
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
          },
          scope,
        );
      },
      delete: (_userId, shelterId, scope) => getClient().shelters.deleteForMember(shelterId, scope),
      requestPayer: (_userId, payerUserId, year, eventId) =>
        getClient().shelters.requestPayer({ payerUserId, ...shelterScope(year, eventId) }),
      async pendingPayerRequests(_userId, year, eventId) {
        return (await getClient().shelters.pendingPayerRequests(shelterScope(year, eventId))).data;
      },
      async resolvePayerRequests(_userId, shelterId, decisions, year, eventId) {
        await getClient().shelters.resolvePayerRequests({
          shelterId,
          decisions,
          ...optionalShelterScope(year, eventId),
        });
      },
      async join(_userId, shelterId, scope) {
        await getClient().shelters.join(shelterId, scope);
      },
      async leave(_userId, assignmentId, scope) {
        await getClient().shelters.leave(assignmentId, scope);
      },
      async invite(_userId, shelterId, inviteeUserId, scope) {
        await getClient().shelters.invite(shelterId, inviteeUserId, scope);
      },
      async respond(_userId, assignmentId, accept, scope) {
        await getClient().shelters.respond(assignmentId, accept, scope);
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
