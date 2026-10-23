"use server";

import { EVENTS, track } from "@/lib/analytics";
import { invalidate } from "@/lib/cache";
import type { BikeStatus, RentalStatus } from "@/lib/contracts/inventory";
import { ForbiddenError, ValidationError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import type { Result } from "@/lib/errors/result";
import { requirePlayaosMember } from "@/lib/playaos/request";

async function adminContext() {
  const context = await requirePlayaosMember();
  if (context.member.role !== "admin" && context.member.role !== "super_admin")
    throw new ForbiddenError("Admin access required");
  return context;
}

export async function checkoutBike(rentalId: string, bikeInventoryId: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { domains, member } = await adminContext();
      await domains.bikes.adminOperation({ action: "checkout", rentalId, bikeInventoryId });
      track(member.id, EVENTS.BIKE_CHECKED_OUT, { rentalId, bikeInventoryId });
      invalidate.adminBikes();
    },
    { action: "checkoutBike" },
  );
}
export async function returnBike(
  rentalId: string,
  depositStatus: "refunded" | "forfeited",
  damageNotes?: string,
): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { domains, member } = await adminContext();
      await domains.bikes.adminOperation({ action: "return", rentalId, depositStatus, damageNotes });
      track(member.id, EVENTS.BIKE_RETURNED, { rentalId, depositStatus });
      invalidate.adminBikes();
    },
    { action: "returnBike" },
  );
}
export async function addBikeToInventory(formData: FormData): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { domains, member } = await adminContext();
      const bikeId = (formData.get("bike_id") as string | null)?.trim() ?? "";
      const typeId = (formData.get("type_id") as string | null)?.trim() ?? "";
      const notes = (formData.get("notes") as string | null)?.trim() ?? "";
      if (!bikeId) throw new ValidationError("Bike ID is required", { bike_id: "Required" });
      if (!typeId) throw new ValidationError("Bike type is required", { type_id: "Required" });
      await domains.bikes.adminOperation({ action: "add", bikeId, typeId, notes });
      track(member.id, EVENTS.BIKE_ADDED_TO_INVENTORY, { bikeId, typeId });
      invalidate.adminBikes();
    },
    { action: "addBikeToInventory" },
  );
}
export async function markBikeRentalPaid(rentalId: string, confirmationNumber: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { domains, member } = await adminContext();
      const normalizedRentalId = rentalId.trim();
      const normalizedConfirmationNumber = confirmationNumber.trim();
      if (!normalizedRentalId) throw new ValidationError("Rental ID is required", { rentalId: "Required" });
      if (!normalizedConfirmationNumber)
        throw new ValidationError("Confirmation number is required", { confirmationNumber: "Required" });
      await domains.bikes.adminOperation({
        action: "mark_paid",
        rentalId: normalizedRentalId,
        confirmationNumber: normalizedConfirmationNumber,
      });
      invalidate.adminBikes();
      invalidate.memberBikes();
      track(member.id, EVENTS.MANUAL_PAYMENT_RECORDED, { paymentType: "bike_deposit", rentalId: normalizedRentalId });
    },
    { action: "markBikeRentalPaid" },
  );
}
export async function updateBikeStatus(bikeId: string, status: BikeStatus, notes?: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { domains } = await adminContext();
      await domains.bikes.adminOperation({ action: "bike_status", bikeId, status, notes });
      invalidate.adminBikes();
    },
    { action: "updateBikeStatus" },
  );
}
export async function updateRentalStatus(rentalId: string, status: RentalStatus): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { domains } = await adminContext();
      await domains.bikes.adminOperation({ action: "rental_status", rentalId, status });
      invalidate.adminBikes();
    },
    { action: "updateRentalStatus" },
  );
}
export async function nudgeUnansweredBikeInterest(): Promise<Result<{ sent: number; failed: number }>> {
  return withErrorHandling(
    async () => {
      const { domains } = await adminContext();
      const result = await domains.bikes.adminOperation({ action: "nudge_interest" });
      invalidate.bikeInterest();
      return { sent: result.sent ?? 0, failed: result.failed ?? 0 };
    },
    { action: "nudgeUnansweredBikeInterest" },
  );
}
export async function sendBikeBookingLink(userId: string): Promise<Result<{ sent: true }>> {
  return withErrorHandling(
    async () => {
      const { domains } = await adminContext();
      await domains.bikes.adminOperation({ action: "booking_link", memberId: userId });
      return { sent: true as const };
    },
    { action: "sendBikeBookingLink" },
  );
}
