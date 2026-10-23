"use server";

import type { VehiclePassStatus } from "@playaos/api-client";

import { invalidate } from "@/lib/cache";
import { ValidationError } from "@/lib/errors/errors";
import { requirePlayaosAdmin } from "@/lib/playaos/request";

import { TICKET_STATUSES, type TicketStatus } from "./ticket-statuses";
import { VEHICLE_PASS_STATUSES } from "./vehicle-pass-statuses";

function parseUserId(formData: FormData): string {
  const raw = formData.get("userId");
  if (typeof raw !== "string" || !raw.trim()) {
    throw new ValidationError("userId is required");
  }
  return raw.trim();
}

function parseTicketStatusField(formData: FormData): TicketStatus {
  const raw = formData.get("status");
  if (typeof raw !== "string" || !(TICKET_STATUSES as readonly string[]).includes(raw)) {
    throw new ValidationError("Invalid ticket status");
  }
  return raw as TicketStatus;
}

function parseTicketConfirmation(formData: FormData): string | null {
  const raw = formData.get("confirmationNumber");
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== "string") {
    throw new ValidationError("confirmationNumber must be a string");
  }
  return raw.trim() || null;
}

function parseVehiclePassForm(formData: FormData): {
  userId: string;
  status: VehiclePassStatus | null;
  confirmationNumber: string | null;
} {
  const userId = parseUserId(formData);
  const statusRaw = formData.get("status");
  const statusStr = typeof statusRaw === "string" ? statusRaw : "";
  if (statusStr !== "" && !(VEHICLE_PASS_STATUSES as readonly string[]).includes(statusStr)) {
    throw new ValidationError("Invalid vehicle pass status");
  }
  const confRaw = formData.get("confirmationNumber");
  if (confRaw !== null && confRaw !== undefined && typeof confRaw !== "string") {
    throw new ValidationError("confirmationNumber must be a string");
  }
  const confirmationNumber = typeof confRaw === "string" ? confRaw.trim() || null : null;
  return {
    userId,
    status: statusStr === "" ? null : (statusStr as VehiclePassStatus),
    confirmationNumber,
  };
}

export async function updateTicketStatus(formData: FormData) {
  const { tickets } = await requirePlayaosAdmin();
  const userId = parseUserId(formData);
  const status = parseTicketStatusField(formData);
  const confirmationNumber = parseTicketConfirmation(formData);
  const currentYear = new Date().getFullYear();

  await tickets.updateTicket(userId, currentYear, status, confirmationNumber);

  invalidate.adminTickets();
}

export async function updateVehiclePassStatus(formData: FormData) {
  const { tickets } = await requirePlayaosAdmin();
  const { userId, status, confirmationNumber } = parseVehiclePassForm(formData);
  const currentYear = new Date().getFullYear();

  await tickets.updateVehiclePass(userId, currentYear, status, confirmationNumber);

  invalidate.adminTickets();
}
