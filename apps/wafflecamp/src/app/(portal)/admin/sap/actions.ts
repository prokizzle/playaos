"use server";

import { invalidate } from "@/lib/cache";
import { ActionError, AuthError, ForbiddenError } from "@/lib/errors/errors";
import { logError } from "@/lib/errors/logger";
import type { SapAction } from "@/lib/playaos/domains/sap";
import { resolveBackend } from "@/lib/playaos/flag";

export type SapMutationResult = { error?: string };

async function execute(action: SapAction, formData: FormData): Promise<SapMutationResult> {
  if (resolveBackend("sap") === "legacy") {
    const legacy = await import("@/lib/playaos/domains/sap-legacy-actions");
    return legacy[action](formData);
  }
  try {
    const { requirePlayaosAdmin } = await import("@/lib/playaos/request");
    const { sap } = await requirePlayaosAdmin();
    await sap.execute(action, formData);
    invalidate.adminSap();
    return {};
  } catch (error) {
    if (error instanceof AuthError) return { error: "Not authenticated" };
    if (error instanceof ForbiddenError) return { error: "Admin access required" };
    logError(error, { action });
    return {
      error: error instanceof ActionError || error instanceof Error ? error.message : "Could not save SAP changes.",
    };
  }
}

export async function addDayAllocation(formData: FormData): Promise<SapMutationResult> {
  return execute("addDayAllocation", formData);
}

export async function updateDayAllocation(formData: FormData): Promise<SapMutationResult> {
  return execute("updateDayAllocation", formData);
}

export async function deleteDayAllocation(formData: FormData): Promise<SapMutationResult> {
  return execute("deleteDayAllocation", formData);
}

export async function updateAllocation(formData: FormData): Promise<SapMutationResult> {
  return execute("updateAllocation", formData);
}

export async function createAssignment(formData: FormData): Promise<SapMutationResult> {
  return execute("createAssignment", formData);
}

export async function updateAssignment(formData: FormData): Promise<SapMutationResult> {
  return execute("updateAssignment", formData);
}

export async function deleteAssignment(formData: FormData): Promise<SapMutationResult> {
  return execute("deleteAssignment", formData);
}
