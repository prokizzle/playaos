import type { PlayaOSClient } from "@playaos/api-client";

import type { AdminSapPageData } from "@/app/(portal)/admin/sap/data";
import { ValidationError } from "@/lib/errors/errors";

import { loadSapPage } from "./sap-page";

export type SapAction =
  | "addDayAllocation"
  | "updateDayAllocation"
  | "deleteDayAllocation"
  | "updateAllocation"
  | "createAssignment"
  | "updateAssignment"
  | "deleteAssignment";
export interface SapDomain {
  getPageData(): Promise<AdminSapPageData>;
  execute(action: SapAction, formData: FormData): Promise<void>;
}

function required(form: FormData, key: string): string {
  const value = form.get(key);
  if (typeof value !== "string" || !value.trim()) throw new ValidationError(`${key} is required`);
  return value.trim();
}
function number(form: FormData, key: string, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  const value = Number(required(form, key));
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new ValidationError(`Invalid ${key}`);
  return value;
}
function optional(form: FormData, key: string): string | null {
  const value = form.get(key);
  return typeof value === "string" && value.trim() ? value.trim() : null;
}
export function buildSapDomain(getClient: () => PlayaOSClient): SapDomain {
  return {
    getPageData: () => loadSapPage(getClient()),
    async execute(action, form) {
      const client = getClient().sap;
      const notes = optional(form, "notes");
      switch (action) {
        case "addDayAllocation":
          await client.dayAllocations.upsert({
            year: number(form, "year", 2000, 2100),
            accessDate: required(form, "accessDate"),
            slotsAvailable: number(form, "slotsAvailable"),
            notes,
          });
          break;
        case "updateDayAllocation":
          await client.dayAllocations.update(required(form, "allocationId"), {
            slotsAvailable: number(form, "slotsAvailable"),
            notes,
          });
          break;
        case "deleteDayAllocation":
          await client.dayAllocations.remove(required(form, "allocationId"));
          break;
        case "updateAllocation":
          await client.allocation.update({
            year: number(form, "year", 2000, 2100),
            totalAllocated: number(form, "totalAllocated"),
            notes,
          });
          break;
        case "createAssignment":
          await client.assignments.create({
            userId: required(form, "userId"),
            year: number(form, "year", 2000, 2100),
            sapNumber: optional(form, "sapNumber"),
            vehicleDescription: optional(form, "vehicleDescription"),
            licensePlate: optional(form, "licensePlate"),
            arrivalDate: optional(form, "arrivalDate"),
            notes,
          });
          break;
        case "updateAssignment":
          await client.assignments.update({
            assignmentId: required(form, "assignmentId"),
            sapNumber: optional(form, "sapNumber"),
            vehicleDescription: optional(form, "vehicleDescription"),
            licensePlate: optional(form, "licensePlate"),
            arrivalDate: optional(form, "arrivalDate"),
            notes,
          });
          break;
        case "deleteAssignment":
          await client.assignments.remove(required(form, "assignmentId"));
          break;
      }
    },
  };
}
