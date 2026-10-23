import { invalidate } from "@/lib/cache";
import { ActionError, AuthError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors/errors";
import { requireAuth } from "@/lib/errors/helpers";
import { logError } from "@/lib/errors/logger";
import { requireAdminProfile } from "@/lib/queries/profiles";
import { createServiceClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database";

export type SapMutationResult = { error?: string };

type ServiceClient = ReturnType<typeof createServiceClient>;

async function requireAdminSapMutation(): Promise<{ supabase: ServiceClient } | { error: string }> {
  try {
    const user = await requireAuth();
    const supabase = createServiceClient();
    await requireAdminProfile(supabase, user.id);
    return { supabase };
  } catch (e) {
    if (e instanceof AuthError) return { error: "Not authenticated" };
    if (e instanceof ForbiddenError) return { error: "Admin access required" };
    if (e instanceof NotFoundError) return { error: "Admin access required" };
    if (e instanceof ActionError) {
      logError(e, { action: "sap.requireAdminProfile" });
      return { error: "Could not verify admin access. Please try again." };
    }
    throw e;
  }
}

function parseRequiredString(key: string, formData: FormData): string {
  const raw = formData.get(key);
  if (typeof raw !== "string" || !raw.trim()) {
    throw new ValidationError(`${key} is required`);
  }
  return raw.trim();
}

function parseSapYear(formData: FormData): number {
  const raw = formData.get("year");
  if (typeof raw !== "string" || !raw.trim()) {
    throw new ValidationError("year is required");
  }
  const y = Number.parseInt(raw, 10);
  if (!Number.isInteger(y) || y < 2000 || y > 2100) {
    throw new ValidationError("year must be between 2000 and 2100");
  }
  return y;
}

function parseNonNegativeInt(key: string, formData: FormData): number {
  const raw = formData.get(key);
  if (typeof raw !== "string" || raw.trim() === "") {
    throw new ValidationError(`${key} is required`);
  }
  const n = Number.parseInt(raw, 10);
  if (!Number.isInteger(n) || n < 0) {
    throw new ValidationError(`${key} must be a non-negative integer`);
  }
  return n;
}

export async function addDayAllocation(formData: FormData): Promise<SapMutationResult> {
  const ctx = await requireAdminSapMutation();
  if ("error" in ctx) return { error: ctx.error };
  const { supabase } = ctx;

  let year: number;
  let accessDate: string;
  let slotsAvailable: number;
  let notes: string;
  try {
    year = parseSapYear(formData);
    accessDate = parseRequiredString("accessDate", formData);
    slotsAvailable = parseNonNegativeInt("slotsAvailable", formData);
    notes = formData.get("notes") as string;
  } catch (e) {
    if (e instanceof ValidationError) return { error: e.message };
    throw e;
  }

  // biome-ignore lint/suspicious/noExplicitAny: sap_day_allocations not yet in generated types
  const { error } = await (supabase as any).from("sap_day_allocations").insert({
    year,
    access_date: accessDate,
    slots_available: slotsAvailable,
    notes: notes || null,
  });

  if (error) {
    logError(error, { action: "addDayAllocation" });
    return { error: "Could not add day allocation. Please try again." };
  }

  invalidate.adminSap();
  return {};
}

export async function updateDayAllocation(formData: FormData): Promise<SapMutationResult> {
  const ctx = await requireAdminSapMutation();
  if ("error" in ctx) return { error: ctx.error };
  const { supabase } = ctx;

  let allocationId: string;
  let slotsAvailable: number;
  let notes: string;
  try {
    allocationId = parseRequiredString("allocationId", formData);
    slotsAvailable = parseNonNegativeInt("slotsAvailable", formData);
    notes = formData.get("notes") as string;
  } catch (e) {
    if (e instanceof ValidationError) return { error: e.message };
    throw e;
  }

  // biome-ignore lint/suspicious/noExplicitAny: sap_day_allocations not yet in generated types
  const { error } = await (supabase as any)
    .from("sap_day_allocations")
    .update({
      slots_available: slotsAvailable,
      notes: notes || null,
    })
    .eq("id", allocationId);

  if (error) {
    logError(error, { action: "updateDayAllocation" });
    return { error: "Could not update day allocation. Please try again." };
  }

  invalidate.adminSap();
  return {};
}

export async function deleteDayAllocation(formData: FormData): Promise<SapMutationResult> {
  const ctx = await requireAdminSapMutation();
  if ("error" in ctx) return { error: ctx.error };
  const { supabase } = ctx;

  let allocationId: string;
  try {
    allocationId = parseRequiredString("allocationId", formData);
  } catch (e) {
    if (e instanceof ValidationError) return { error: e.message };
    throw e;
  }

  // biome-ignore lint/suspicious/noExplicitAny: sap_day_allocations not yet in generated types
  const { error } = await (supabase as any).from("sap_day_allocations").delete().eq("id", allocationId);

  if (error) {
    logError(error, { action: "deleteDayAllocation" });
    return { error: "Could not remove day allocation. Please try again." };
  }

  invalidate.adminSap();
  return {};
}

export async function updateAllocation(formData: FormData): Promise<SapMutationResult> {
  const ctx = await requireAdminSapMutation();
  if ("error" in ctx) return { error: ctx.error };
  const { supabase } = ctx;

  let year: number;
  let totalAllocated: number;
  let notes: string;
  try {
    year = parseSapYear(formData);
    totalAllocated = parseNonNegativeInt("totalAllocated", formData);
    notes = formData.get("notes") as string;
  } catch (e) {
    if (e instanceof ValidationError) return { error: e.message };
    throw e;
  }

  const { error } = await supabase.from("sap_allocations").upsert({
    year,
    total_allocated: totalAllocated,
    notes: notes || null,
  });

  if (error) {
    logError(error, { action: "updateAllocation" });
    return { error: "Could not update overall allocation. Please try again." };
  }

  invalidate.adminSap();
  return {};
}

export async function createAssignment(formData: FormData): Promise<SapMutationResult> {
  const ctx = await requireAdminSapMutation();
  if ("error" in ctx) return { error: ctx.error };
  const { supabase } = ctx;

  let userId: string;
  let year: number;
  let sapNumber: string;
  let vehicleDescription: string;
  let licensePlate: string;
  let arrivalDate: string;
  let notes: string;
  try {
    userId = parseRequiredString("userId", formData);
    year = parseSapYear(formData);
    sapNumber = formData.get("sapNumber") as string;
    vehicleDescription = formData.get("vehicleDescription") as string;
    licensePlate = formData.get("licensePlate") as string;
    arrivalDate = formData.get("arrivalDate") as string;
    notes = formData.get("notes") as string;
  } catch (e) {
    if (e instanceof ValidationError) return { error: e.message };
    throw e;
  }

  type SapAssignmentInsert = Database["public"]["Tables"]["sap_assignments"]["Insert"] & {
    sap_number?: string | null;
  };
  const payload: SapAssignmentInsert = {
    user_id: userId,
    year,
    sap_number: sapNumber || null,
    vehicle_description: vehicleDescription || null,
    license_plate: licensePlate || null,
    arrival_date: arrivalDate || null,
    notes: notes || null,
  };
  const { error } = await supabase.from("sap_assignments").insert(payload);

  if (error) {
    logError(error, { action: "createAssignment" });
    return { error: "Could not create assignment. Please try again." };
  }

  invalidate.adminSap();
  return {};
}

export async function updateAssignment(formData: FormData): Promise<SapMutationResult> {
  const ctx = await requireAdminSapMutation();
  if ("error" in ctx) return { error: ctx.error };
  const { supabase } = ctx;

  let assignmentId: string;
  let sapNumber: string;
  let vehicleDescription: string;
  let licensePlate: string;
  let arrivalDate: string;
  let notes: string;
  try {
    assignmentId = parseRequiredString("assignmentId", formData);
    sapNumber = formData.get("sapNumber") as string;
    vehicleDescription = formData.get("vehicleDescription") as string;
    licensePlate = formData.get("licensePlate") as string;
    arrivalDate = formData.get("arrivalDate") as string;
    notes = formData.get("notes") as string;
  } catch (e) {
    if (e instanceof ValidationError) return { error: e.message };
    throw e;
  }

  type SapAssignmentUpdate = Database["public"]["Tables"]["sap_assignments"]["Update"] & {
    sap_number?: string | null;
  };
  const updatePayload: SapAssignmentUpdate = {
    sap_number: sapNumber || null,
    vehicle_description: vehicleDescription || null,
    license_plate: licensePlate || null,
    arrival_date: arrivalDate || null,
    notes: notes || null,
  };
  const { error } = await supabase.from("sap_assignments").update(updatePayload).eq("id", assignmentId);

  if (error) {
    logError(error, { action: "updateAssignment" });
    return { error: "Could not update assignment. Please try again." };
  }

  invalidate.adminSap();
  return {};
}

export async function deleteAssignment(formData: FormData): Promise<SapMutationResult> {
  const ctx = await requireAdminSapMutation();
  if ("error" in ctx) return { error: ctx.error };
  const { supabase } = ctx;

  let assignmentId: string;
  try {
    assignmentId = parseRequiredString("assignmentId", formData);
  } catch (e) {
    if (e instanceof ValidationError) return { error: e.message };
    throw e;
  }

  const { error } = await supabase.from("sap_assignments").delete().eq("id", assignmentId);

  if (error) {
    logError(error, { action: "deleteAssignment" });
    return { error: "Could not remove assignment. Please try again." };
  }

  invalidate.adminSap();
  return {};
}
