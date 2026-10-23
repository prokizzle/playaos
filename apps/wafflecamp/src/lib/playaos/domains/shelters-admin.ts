import type { AdminShelterOperation, OwnerShelterCreate, OwnerShelterPatch, PlayaOSClient } from "@playaos/api-client";

import { ValidationError } from "@/lib/errors/errors";

import type { PlayaosBackend } from "../flag";
import type { AdminCreateShelterInput } from "./shelters-legacy-admin";

export interface AdminShelterOperations {
  adminOperation(input: AdminShelterOperation): ReturnType<PlayaOSClient["shelters"]["adminOperation"]>;
}

export function toAdminShelterData(data: AdminCreateShelterInput): OwnerShelterCreate;
export function toAdminShelterData(data: Omit<AdminCreateShelterInput, "shelter_type">): OwnerShelterPatch;
export function toAdminShelterData(data: Partial<AdminCreateShelterInput>): OwnerShelterCreate | OwnerShelterPatch {
  const amperage = data.rv_amperage;
  if (amperage !== undefined && amperage !== null && amperage !== 30 && amperage !== 50)
    throw new ValidationError("RV amperage must be 30 or 50");
  const mapped: OwnerShelterPatch = {
    name: data.name,
    maxOccupants: data.max_occupants,
    rvLengthFt: data.rv_length_ft,
    rvAmperage: amperage,
    shelterLengthFt: data.shelter_length_ft,
    shelterWidthFt: data.shelter_width_ft,
    shelterHeightFt: data.shelter_height_ft,
    needsPower: data.needs_power,
    needsPumping: data.needs_pumping,
    shelterDescription: data.shelter_description,
  };
  return data.shelter_type
    ? { ...mapped, shelterType: data.shelter_type, maxOccupants: data.max_occupants ?? 1 }
    : mapped;
}

function fromApiData(data: OwnerShelterPatch) {
  return {
    name: data.name,
    max_occupants: data.maxOccupants,
    rv_length_ft: data.rvLengthFt,
    rv_amperage: data.rvAmperage,
    shelter_length_ft: data.shelterLengthFt,
    shelter_width_ft: data.shelterWidthFt,
    shelter_height_ft: data.shelterHeightFt,
    needs_power: data.needsPower,
    needs_pumping: data.needsPumping,
    shelter_description: data.shelterDescription,
  };
}

export function buildAdminShelterOperations(
  getClient: () => PlayaOSClient,
  backend: PlayaosBackend,
): AdminShelterOperations {
  return {
    async adminOperation(input) {
      if (backend === "playaos") return getClient().shelters.adminOperation(input);
      const legacy = await import("./shelters-legacy-admin");
      switch (input.action) {
        case "approve":
          await legacy.approveShelterAssignment(input.assignmentId);
          break;
        case "remove":
          await legacy.removeShelterAssignment(input.assignmentId);
          break;
        case "status":
          if (!["pending", "confirmed", "invited", "declined"].includes(input.status))
            throw new ValidationError("Invalid assignment status");
          await legacy.adminSetAssignmentStatus(
            input.assignmentId,
            input.status as "pending" | "confirmed" | "invited" | "declined",
          );
          break;
        case "assign":
          await legacy.adminAssignToShelter(input.shelterId, input.userId, {
            forceOverCapacity: input.forceOverCapacity,
          });
          break;
        case "move":
          await legacy.adminMoveAssignment(input.userId, input.shelterId, {
            forceOverCapacity: input.forceOverCapacity,
          });
          break;
        case "transfer":
          await legacy.adminTransferOwnership(input.shelterId, input.newOwnerUserId);
          break;
        case "create":
          return {
            success: true,
            ...(await legacy.adminCreateShelterForMember(input.ownerUserId, {
              ...fromApiData(input.data),
              shelter_type: input.data.shelterType,
            })),
          };
        case "update":
          return { success: true, ...(await legacy.updateShelter(input.shelterId, fromApiData(input.data))) };
        case "placement":
          if (input.mapX === null || input.mapY === null) await legacy.clearShelterPlacement(input.shelterId);
          else await legacy.updateShelterPlacement(input.shelterId, input.mapX, input.mapY);
          break;
        case "delete":
          await legacy.adminDeleteShelter(input.shelterId);
          break;
      }
      return { success: true };
    },
  };
}
