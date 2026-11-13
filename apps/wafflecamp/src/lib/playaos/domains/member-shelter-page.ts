import type { PlayaOSClient } from "@playaos/api-client";

import { checkShelterGate } from "@/lib/gates";

import type { EventSelectionScope } from "../event-selection";
import type { PlayaosBackend } from "../flag";
import { getMemberShelterPageLegacy } from "./member-shelter-page-legacy";

export interface MemberShelterCard {
  id: string;
  name: string | null;
  shelter_type: string;
  max_occupants: number;
  rv_length_ft: number | null;
  rv_amperage: number | null;
  shelter_length_ft: number | null;
  shelter_width_ft: number | null;
  shelter_height_ft: number | null;
  needs_power: boolean | null;
  needs_pumping: boolean | null;
  shelter_description: string | null;
  members: Array<{ id: string; name: string; is_owner: boolean; assignment_id: string; status: string }>;
}
export interface MemberShelterPageData {
  currentShelter: MemberShelterCard | null;
  availableShelters: MemberShelterCard[];
  pendingInvites: Array<{
    id: string;
    shelter: { id: string; name: string | null; shelterType: string; ownerName: string | null };
  }>;
  shelterGate: ReturnType<typeof checkShelterGate>;
}

type ApiShelter = Awaited<ReturnType<PlayaOSClient["shelters"]["memberPage"]>>["availableShelters"][number];
function fromApiShelter(shelter: ApiShelter): MemberShelterCard {
  return {
    id: shelter.id,
    name: shelter.name,
    shelter_type: shelter.shelterType,
    max_occupants: shelter.maxOccupants,
    rv_length_ft: shelter.rvLengthFt,
    rv_amperage: shelter.rvAmperage,
    shelter_length_ft: shelter.shelterLengthFt,
    shelter_width_ft: shelter.shelterWidthFt,
    shelter_height_ft: shelter.shelterHeightFt,
    needs_power: shelter.needsPower,
    needs_pumping: shelter.needsPumping,
    shelter_description: shelter.shelterDescription,
    members: shelter.members.map((member) => ({
      id: member.id,
      name: member.name ?? "Unknown",
      is_owner: member.isOwner,
      assignment_id: member.assignmentId,
      status: member.status,
    })),
  };
}

export function memberShelterPage(getClient: () => PlayaOSClient, backend: PlayaosBackend) {
  return async (userId: string, year: number, scope?: EventSelectionScope): Promise<MemberShelterPageData> => {
    if (backend === "legacy") return getMemberShelterPageLegacy(userId, year);
    const client = getClient();
    // The gate reads the same scope as the page: an unscoped dashboard can 409 in a multi-event year.
    // The scope goes as given, year included (#2509 review, r4560678056): an undated event with no
    // camp-year mapping needs it. `year` is used only when there is no scope, as on main.
    const [page, dashboard] = await Promise.all([
      client.shelters.memberPage(scope ?? { year }),
      client.members.dashboard(scope),
    ]);
    return {
      currentShelter: page.currentAssignment ? fromApiShelter(page.currentAssignment.shelter) : null,
      availableShelters: page.availableShelters.map(fromApiShelter),
      pendingInvites: page.pendingInvites,
      shelterGate: checkShelterGate(dashboard.gateInput),
    };
  };
}
