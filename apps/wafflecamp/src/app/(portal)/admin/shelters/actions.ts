"use server";

import { invalidate } from "@/lib/cache";
import type { ShelterAssignmentStatus } from "@/lib/contracts/shelters";
import { ActionError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import type { Result } from "@/lib/errors/result";
import { toAdminShelterData } from "@/lib/playaos/domains/shelters-admin";
import { requirePlayaosAdmin } from "@/lib/playaos/request";

export type { AdminCreateShelterInput } from "@/lib/playaos/domains/shelters-legacy-admin";

import type { AdminCreateShelterInput } from "@/lib/playaos/domains/shelters-legacy-admin";

export async function approveShelterAssignment(assignmentId: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { shelters } = await requirePlayaosAdmin();
      await shelters.adminOperation({ action: "approve", assignmentId });
      invalidate.adminShelters();
      invalidate.memberShelter();
    },
    { action: "approveShelterAssignment" },
  );
}

export async function removeShelterAssignment(assignmentId: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { shelters } = await requirePlayaosAdmin();
      await shelters.adminOperation({ action: "remove", assignmentId });
      invalidate.adminShelters();
      invalidate.memberShelter();
    },
    { action: "removeShelterAssignment" },
  );
}

export async function adminAssignToShelter(
  shelterId: string,
  userId: string,
  options?: { forceOverCapacity?: boolean },
): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { shelters } = await requirePlayaosAdmin();
      await shelters.adminOperation({
        action: "assign",
        shelterId,
        userId,
        forceOverCapacity: options?.forceOverCapacity,
      });
      invalidate.adminShelters();
      invalidate.memberShelter();
    },
    { action: "adminAssignToShelter" },
  );
}

export async function adminMoveAssignment(
  userId: string,
  toShelterId: string,
  options?: { forceOverCapacity?: boolean },
): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { shelters } = await requirePlayaosAdmin();
      await shelters.adminOperation({
        action: "move",
        shelterId: toShelterId,
        userId,
        forceOverCapacity: options?.forceOverCapacity,
      });
      invalidate.adminShelters();
      invalidate.memberShelter();
    },
    { action: "adminMoveAssignment" },
  );
}

export async function adminTransferOwnership(shelterId: string, newOwnerUserId: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { shelters } = await requirePlayaosAdmin();
      await shelters.adminOperation({ action: "transfer", shelterId, newOwnerUserId });
      invalidate.adminShelters();
      invalidate.memberShelter();
    },
    { action: "adminTransferOwnership" },
  );
}

export async function adminCreateShelterForMember(
  ownerUserId: string,
  data: AdminCreateShelterInput,
): Promise<Result<{ shelterId: string }>> {
  return withErrorHandling(
    async () => {
      const { shelters } = await requirePlayaosAdmin();
      const result = await shelters.adminOperation({ action: "create", ownerUserId, data: toAdminShelterData(data) });
      invalidate.adminShelters();
      invalidate.memberShelter();
      if (!result.shelterId) throw new ActionError("Shelter creation returned no ID", "DATABASE");
      return { shelterId: result.shelterId };
    },
    { action: "adminCreateShelterForMember" },
  );
}

export async function adminSetAssignmentStatus(
  assignmentId: string,
  status: ShelterAssignmentStatus,
): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { shelters } = await requirePlayaosAdmin();
      await shelters.adminOperation({ action: "status", assignmentId, status });
      invalidate.adminShelters();
      invalidate.memberShelter();
    },
    { action: "adminSetAssignmentStatus" },
  );
}

export async function updateShelterPlacement(shelterId: string, mapX: number, mapY: number): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { shelters } = await requirePlayaosAdmin();
      await shelters.adminOperation({ action: "placement", shelterId, mapX, mapY });
      invalidate.adminShelters();
      invalidate.memberShelter();
    },
    { action: "updateShelterPlacement" },
  );
}

export async function clearShelterPlacement(shelterId: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { shelters } = await requirePlayaosAdmin();
      await shelters.adminOperation({ action: "placement", shelterId, mapX: null, mapY: null });
      invalidate.adminShelters();
      invalidate.memberShelter();
    },
    { action: "clearShelterPlacement" },
  );
}

export async function updateShelter(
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
): Promise<Result<{ feesRecalculated: boolean }>> {
  return withErrorHandling(
    async () => {
      const { shelters } = await requirePlayaosAdmin();
      const result = await shelters.adminOperation({ action: "update", shelterId, data: toAdminShelterData(data) });
      invalidate.adminShelters();
      invalidate.memberShelter();
      return { feesRecalculated: result.feesRecalculated ?? false };
    },
    { action: "updateShelter" },
  );
}

export async function adminDeleteShelter(shelterId: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { shelters } = await requirePlayaosAdmin();
      await shelters.adminOperation({ action: "delete", shelterId });
      invalidate.adminShelters();
      invalidate.memberShelter();
    },
    { action: "adminDeleteShelter" },
  );
}
