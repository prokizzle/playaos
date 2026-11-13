"use server";

import { EVENTS, track } from "@/lib/analytics";
import { invalidate } from "@/lib/cache";
import { assertValidShelterData, type ShelterType } from "@/lib/contracts/shelters";
import { withErrorHandling } from "@/lib/errors";
import { parsePageScope } from "@/lib/playaos/member-page-scope";
import { requirePlayaosMember } from "@/lib/playaos/request";

// Every action takes the scope the shelter page rendered for as its first argument: the page binds
// it (`action.bind(null, scope)`), so a write lands in the event the page showed (#2509 review
// round 5). `undefined` is the configured-year page, which writes exactly as before.

export async function createShelter(rendered: unknown, formData: FormData) {
  return withErrorHandling(
    async () => {
      const shelterType = formData.get("shelter_type") as string;
      const name = formData.get("name") as string;
      const maxOccupants = parseInt(formData.get("max_occupants") as string, 10) || 1;
      const rvLengthFt = formData.get("rv_length_ft") ? parseInt(formData.get("rv_length_ft") as string, 10) : null;
      const rvAmperage = formData.get("rv_amperage") ? parseInt(formData.get("rv_amperage") as string, 10) : null;
      const shelterLengthFt = formData.get("shelter_length_ft")
        ? parseFloat(formData.get("shelter_length_ft") as string)
        : null;
      const shelterWidthFt = formData.get("shelter_width_ft")
        ? parseFloat(formData.get("shelter_width_ft") as string)
        : null;
      const shelterHeightFt = formData.get("shelter_height_ft")
        ? parseFloat(formData.get("shelter_height_ft") as string)
        : null;
      const needsPower = formData.get("needs_power") === "true";
      const needsPumping = formData.get("needs_pumping") === "true";
      const shelterDescription = formData.get("shelter_description") as string | null;

      // Validate shelter data via DBC contract
      assertValidShelterData({
        shelter_type: shelterType as ShelterType,
        name,
        max_occupants: maxOccupants,
        rv_length_ft: rvLengthFt,
        rv_amperage: rvAmperage,
        shelter_length_ft: shelterLengthFt,
        shelter_width_ft: shelterWidthFt,
        shelter_height_ft: shelterHeightFt,
        needs_power: needsPower,
        needs_pumping: needsPumping,
        shelter_description: shelterDescription,
      });

      // The bound scope goes as given (#2509 review r4560678056): the clock year only without one, as on
      // main, and never in place of a selection's own (possibly absent) year.
      const scope = parsePageScope(rendered);
      const year = new Date().getFullYear();

      const { domains, member: user } = await requirePlayaosMember();
      const result = await domains.shelters.create(user.id, {
        shelterType,
        name,
        maxOccupants,
        rvLengthFt,
        rvAmperage,
        shelterLengthFt,
        shelterWidthFt,
        shelterHeightFt,
        needsPower,
        needsPumping,
        shelterDescription,
        year,
        scope,
      });

      invalidate.memberShelter();
      track(user.id, EVENTS.SHELTER_CREATED, { shelterId: result.shelterId, shelterType });
      return { shelterId: result.shelterId };
    },
    { action: "createShelter" },
  );
}

export async function joinShelter(rendered: unknown, shelterId: string) {
  return withErrorHandling(
    async () => {
      const scope = parsePageScope(rendered);
      const { domains, member: user } = await requirePlayaosMember();
      await domains.shelters.join(user.id, shelterId, scope);

      invalidate.memberShelter();
      track(user.id, EVENTS.SHELTER_JOINED, { shelterId });
      return undefined;
    },
    { action: "joinShelter" },
  );
}

export async function leaveShelter(rendered: unknown, assignmentId: string) {
  return withErrorHandling(
    async () => {
      const scope = parsePageScope(rendered);
      const { domains, member: user } = await requirePlayaosMember();
      await domains.shelters.leave(user.id, assignmentId, scope);

      invalidate.memberShelter();
      track(user.id, EVENTS.SHELTER_LEFT, { assignmentId });
      return undefined;
    },
    { action: "leaveShelter" },
  );
}

/**
 * Attending members the owner of `shelterId` may still invite.
 *
 * Returns the whole eligible set in one shot: it is bounded by a single camp
 * year's attendees, so the combobox searches it locally instead of hitting the
 * server on every keystroke.
 */
export async function listShelterInviteCandidates(rendered: unknown, shelterId: string) {
  return withErrorHandling(
    async () => {
      const scope = parsePageScope(rendered);
      const { domains, member } = await requirePlayaosMember();
      return domains.shelters.inviteCandidates(member.id, shelterId, scope);
    },
    { action: "listShelterInviteCandidates" },
  );
}

export async function inviteToShelter(rendered: unknown, shelterId: string, inviteeUserId: string) {
  return withErrorHandling(
    async () => {
      const scope = parsePageScope(rendered);
      const { domains, member: user } = await requirePlayaosMember();
      await domains.shelters.invite(user.id, shelterId, inviteeUserId, scope);

      invalidate.memberShelter();
      track(user.id, EVENTS.SHELTER_INVITE_SENT, { shelterId, inviteeUserId });
      return undefined;
    },
    { action: "inviteToShelter" },
  );
}

export async function respondToInvite(rendered: unknown, assignmentId: string, accept: boolean) {
  return withErrorHandling(
    async () => {
      const scope = parsePageScope(rendered);
      const { domains, member: user } = await requirePlayaosMember();
      await domains.shelters.respond(user.id, assignmentId, accept, scope);

      invalidate.memberShelter();
      track(user.id, EVENTS.SHELTER_INVITE_RESPONDED, { assignmentId, accepted: accept });
      return undefined;
    },
    { action: "respondToInvite" },
  );
}

export async function updateShelter(
  rendered: unknown,
  shelterId: string,
  data: {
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
  },
) {
  return withErrorHandling(
    async () => {
      const scope = parsePageScope(rendered);
      const { domains, member: user } = await requirePlayaosMember();
      await domains.shelters.update(user.id, shelterId, data, scope);

      invalidate.memberShelter();
      track(user.id, EVENTS.SHELTER_UPDATED, { shelterId });
      return undefined;
    },
    { action: "updateShelter" },
  );
}

export async function deleteShelter(rendered: unknown, shelterId: string) {
  return withErrorHandling(
    async () => {
      const scope = parsePageScope(rendered);
      const { domains, member: user } = await requirePlayaosMember();
      const result = await domains.shelters.delete(user.id, shelterId, scope);

      invalidate.memberShelter();
      track(user.id, EVENTS.SHELTER_DELETED, { shelterId, shelterType: result.shelterType });
      return undefined;
    },
    { action: "deleteShelter" },
  );
}
