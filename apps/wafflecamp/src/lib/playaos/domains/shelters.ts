import type { AdminShelter, PlayaOSClient } from "@playaos/api-client";

import { createClient } from "@/lib/supabase/server";

import { type PlayaosBackend, resolveBackend } from "../flag";
import { buildMemberShelterOperations, type MemberShelterOperations } from "./member-shelters";
import { type AdminShelterOperations, buildAdminShelterOperations } from "./shelters-admin";

export interface AdminShelterRow {
  id: string;
  name: string | null;
  shelter_type: string;
  rv_length_ft: number | null;
  rv_amperage: number | null;
  shelter_length_ft: number | null;
  shelter_width_ft: number | null;
  shelter_height_ft: number | null;
  needs_power: boolean;
  needs_pumping: boolean;
  shelter_description: string | null;
  max_occupants: number;
  owner_user_id: string | null;
  owner_name: string;
  map_x: number | null;
  map_y: number | null;
  members: Array<{
    assignment_id: string;
    id: string;
    name: string;
    is_owner: boolean;
    status: string;
  }>;
}

export interface SheltersDomain extends MemberShelterOperations, AdminShelterOperations {
  listAdmin(year: number): Promise<AdminShelterRow[]>;
}

function nullableNumber(value: string | number | null): number | null {
  return value === null ? null : Number(value);
}

function fromApiShelter(row: AdminShelter): AdminShelterRow {
  return {
    id: row.id,
    name: row.name,
    shelter_type: row.shelterType,
    rv_length_ft: row.rvLengthFt,
    rv_amperage: row.rvAmperage,
    shelter_length_ft: nullableNumber(row.shelterLengthFt),
    shelter_width_ft: nullableNumber(row.shelterWidthFt),
    shelter_height_ft: nullableNumber(row.shelterHeightFt),
    needs_power: row.needsPower ?? false,
    needs_pumping: row.needsPumping ?? false,
    shelter_description: row.shelterDescription,
    max_occupants: row.maxOccupants ?? 1,
    owner_user_id: row.ownerUserId,
    owner_name: row.ownerName || "Unknown",
    map_x: row.mapX,
    map_y: row.mapY,
    members: row.members.map((assignment) => ({
      assignment_id: assignment.id,
      id: assignment.member?.id ?? "",
      name: assignment.member?.name ?? "Unknown",
      is_owner: assignment.isOwner ?? false,
      status: assignment.status ?? "pending",
    })),
  };
}

function playaosShelters(getClient: () => PlayaOSClient): SheltersDomain {
  return {
    ...buildMemberShelterOperations(getClient, "playaos"),
    ...buildAdminShelterOperations(getClient, "playaos"),
    async listAdmin(year) {
      const rows: AdminShelter[] = [];
      let cursor: string | undefined;
      for (;;) {
        const page = await getClient().shelters.adminList({ year, limit: 100, cursor });
        rows.push(...page.data);
        if (!page.nextCursor) break;
        cursor = page.nextCursor;
      }
      return rows.map(fromApiShelter);
    },
  };
}

function legacyShelters(): SheltersDomain {
  return {
    ...buildAdminShelterOperations(() => {
      throw new Error("Legacy shelter operation requested REST client");
    }, "legacy"),
    ...buildMemberShelterOperations(() => {
      throw new Error("Legacy shelter operation requested REST client");
    }, "legacy"),
    async listAdmin(year) {
      const supabase = await createClient();
      const { data } = await supabase
        .from("shelters")
        .select(`
          id, name, shelter_type, rv_length_ft, rv_amperage, shelter_length_ft, shelter_width_ft,
          shelter_height_ft, needs_power, needs_pumping, shelter_description, max_occupants,
          owner_user_id, map_x, map_y, owner:profiles!shelters_owner_user_id_fkey(name),
          shelter_assignments(id, is_owner, status, profile:profiles!shelter_assignments_user_id_fkey(id, name))
        `)
        .eq("year", year)
        .order("created_at", { ascending: false });

      return (data ?? []).map((row) => ({
        id: row.id,
        name: row.name,
        shelter_type: row.shelter_type,
        rv_length_ft: row.rv_length_ft,
        rv_amperage: row.rv_amperage,
        shelter_length_ft: row.shelter_length_ft,
        shelter_width_ft: row.shelter_width_ft,
        shelter_height_ft: row.shelter_height_ft,
        needs_power: row.needs_power ?? false,
        needs_pumping: row.needs_pumping ?? false,
        shelter_description: row.shelter_description,
        max_occupants: row.max_occupants ?? 1,
        owner_user_id: row.owner_user_id,
        owner_name: row.owner?.name || "Unknown",
        map_x: row.map_x,
        map_y: row.map_y,
        members: row.shelter_assignments.map((assignment) => ({
          assignment_id: assignment.id,
          id: assignment.profile?.id ?? "",
          name: assignment.profile?.name ?? "Unknown",
          is_owner: assignment.is_owner ?? false,
          status: assignment.status ?? "pending",
        })),
      }));
    },
  };
}

export function buildSheltersDomain(
  getClient: () => PlayaOSClient,
  backend: PlayaosBackend = resolveBackend("shelters"),
): SheltersDomain {
  return backend === "playaos" ? playaosShelters(getClient) : legacyShelters();
}
