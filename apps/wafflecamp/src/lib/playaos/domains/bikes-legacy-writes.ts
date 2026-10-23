import { BikeBookingLinkEmail } from "@/app/(portal)/admin/bikes/bike-booking-link-email";
import { BikeInterestNudgeEmail } from "@/app/(portal)/admin/bikes/bike-interest-nudge-email";
import { ContractError } from "@/lib/contracts";
import {
  assertBikeRentalConsistency,
  assertCheckoutPreconditions,
  assertReturnPreconditions,
  assertValidBikeStatus,
  assertValidBikeStatusTransition,
  assertValidRentalStatus,
  assertValidRentalStatusTransition,
  type BikeStatus,
  type RentalStatus,
} from "@/lib/contracts/inventory";
import { sendEmail } from "@/lib/email/client";
import { ActionError, NotFoundError, ValidationError } from "@/lib/errors/errors";
import { requireAuth } from "@/lib/errors/helpers";
import { logError } from "@/lib/errors/logger";
import { requireAdminProfile } from "@/lib/queries";
import { loadConfirmedShelterUserIds, loadFullySignedUserIds } from "@/lib/queries/bike-interest";
import { getProfileById, isNoRowForSingle, PROFILE_FIELDS } from "@/lib/queries/profiles";
import { createClient } from "@/lib/supabase/server";

interface NudgeRow {
  user_id: string;
  shelter_wizard_done: boolean | null;
  profiles: { name: string | null; email: string | null; first_name: string | null } | null;
}

const NUDGE_EMAIL_BATCH_SIZE = 10;

export async function checkoutBike(rentalId: string, bikeInventoryId: string): Promise<void> {
  const user = await requireAuth();
  const supabase = await createClient();
  await requireAdminProfile(supabase, user.id);

  const [rentalResult, bikeResult] = await Promise.all([
    supabase
      .from("bike_rentals")
      .select("member_id, status, waiver_signed_at, deposit_paid")
      .eq("id", rentalId)
      .single(),
    supabase.from("bike_inventory").select("status").eq("id", bikeInventoryId).single(),
  ]);
  const rental = rentalResult.data;
  const bike = bikeResult.data;

  if (rentalResult.error) {
    if (rentalResult.error.code === "PGRST116") throw new ActionError("Rental not found", "NOT_FOUND");
    throw new ActionError(rentalResult.error.message, "DATABASE");
  }

  if (bikeResult.error) {
    if (bikeResult.error.code === "PGRST116") throw new ActionError("Bike not found", "NOT_FOUND");
    throw new ActionError(bikeResult.error.message, "DATABASE");
  }

  if (!rental) throw new ActionError("Rental not found", "NOT_FOUND");

  if (!bike) {
    throw new ActionError("Bike not found", "NOT_FOUND");
  }

  try {
    assertCheckoutPreconditions(
      {
        status: rental.status as RentalStatus,
        waiver_signed_at: rental.waiver_signed_at,
        deposit_paid: rental.deposit_paid ?? false,
      },
      { status: bike.status as BikeStatus },
    );
  } catch (e) {
    if (e instanceof ContractError) throw new ActionError(e.message, "VALIDATION");
    throw e;
  }

  // Update the bike inventory to mark as rented
  const { data: inventoryUpdateData, error: inventoryError } = await supabase
    .from("bike_inventory")
    .update({ status: "rented", current_renter_id: rental.member_id, updated_at: new Date().toISOString() })
    .eq("id", bikeInventoryId)
    .select("status")
    .single();

  if (inventoryError) {
    throw new ActionError(inventoryError.message, "DATABASE");
  }

  // Update the rental record
  const { data: rentalUpdateData, error: rentalError } = await supabase
    .from("bike_rentals")
    .update({
      bike_id: bikeInventoryId,
      status: "checked_out",
      checked_out_at: new Date().toISOString(),
      checked_out_by: user.id,
      updated_at: new Date().toISOString(),
    })
    .eq("id", rentalId)
    .select("status")
    .single();

  if (rentalError) {
    throw new ActionError(rentalError.message, "DATABASE");
  }

  try {
    if (rentalUpdateData?.status && inventoryUpdateData?.status) {
      assertBikeRentalConsistency(rentalUpdateData.status as RentalStatus, inventoryUpdateData.status as BikeStatus);
    }
  } catch (e) {
    logError(e, { action: "admin/bikes.checkoutBike.postcondition" });
  }
}

export async function returnBike(
  rentalId: string,
  depositStatus: "refunded" | "forfeited",
  damageNotes?: string,
): Promise<void> {
  const user = await requireAuth();
  const supabase = await createClient();

  // Get the rental with fields needed for precondition checks
  const { data: rental } = await supabase.from("bike_rentals").select("bike_id, status").eq("id", rentalId).single();

  if (!rental?.bike_id) {
    throw new ActionError("Rental or bike not found", "NOT_FOUND");
  }

  try {
    assertReturnPreconditions({ status: rental.status as RentalStatus, bike_id: rental.bike_id });
  } catch (e) {
    if (e instanceof ContractError) throw new ActionError(e.message, "VALIDATION");
    throw e;
  }

  // Update the bike inventory to mark as available
  const { data: inventoryUpdateData, error: inventoryError } = await supabase
    .from("bike_inventory")
    .update({
      status: "available",
      current_renter_id: null,
      notes: damageNotes || null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", rental.bike_id)
    .select("status")
    .single();

  if (inventoryError) {
    throw new ActionError(inventoryError.message, "DATABASE");
  }

  // Update the rental record
  const { data: rentalUpdateData, error: rentalError } = await supabase
    .from("bike_rentals")
    .update({
      status: "returned",
      returned_at: new Date().toISOString(),
      returned_to: user.id,
      deposit_status: depositStatus,
      damage_notes: damageNotes || null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", rentalId)
    .select("status")
    .single();

  if (rentalError) {
    throw new ActionError(rentalError.message, "DATABASE");
  }

  try {
    if (rentalUpdateData?.status && inventoryUpdateData?.status) {
      assertBikeRentalConsistency(rentalUpdateData.status as RentalStatus, inventoryUpdateData.status as BikeStatus);
    }
  } catch (e) {
    logError(e, { action: "admin/bikes.returnBike.postcondition" });
  }
}

export async function addBikeToInventory(formData: FormData): Promise<void> {
  const user = await requireAuth();
  const supabase = await createClient();
  await requireAdminProfile(supabase, user.id);

  const bikeId = (formData.get("bike_id") as string | null)?.trim() ?? "";
  const typeId = (formData.get("type_id") as string | null)?.trim() ?? "";
  const notes = (formData.get("notes") as string | null)?.trim() ?? "";

  if (!bikeId) throw new ValidationError("Bike ID is required", { bike_id: "Required" });
  if (!typeId) throw new ValidationError("Bike type is required", { type_id: "Required" });

  const data = {
    bike_id: bikeId,
    type_id: typeId,
    ownership_type: "camp_owned" as const,
    notes: notes || null,
  };

  const { error } = await supabase.from("bike_inventory").insert(data);

  if (error) {
    throw new ActionError(error.message, "DATABASE");
  }
}

export async function markBikeRentalPaid(rentalId: string, confirmationNumber: string): Promise<void> {
  const user = await requireAuth();
  const supabase = await createClient();
  await requireAdminProfile(supabase, user.id);

  const normalizedRentalId = rentalId.trim();
  const normalizedConfirmationNumber = confirmationNumber.trim();

  if (!normalizedRentalId) throw new ValidationError("Rental ID is required", { rentalId: "Required" });
  if (!normalizedConfirmationNumber) {
    throw new ValidationError("Confirmation number is required", { confirmationNumber: "Required" });
  }
  const manualPaymentTransactionId = `manual:${normalizedConfirmationNumber}`;

  const { data, error } = await supabase
    .from("bike_rentals")
    .update({
      status: "reserved",
      deposit_paid: true,
      payment_transaction_id: manualPaymentTransactionId,
      updated_at: new Date().toISOString(),
    })
    .eq("id", normalizedRentalId)
    .eq("status", "pending_payment")
    .select("id")
    .maybeSingle();

  if (error) {
    throw new ActionError(error.message, "DATABASE");
  }
  if (!data) throw new NotFoundError("Pending bike rental", normalizedRentalId);
}

export async function updateBikeStatus(bikeId: string, status: BikeStatus, notes?: string): Promise<void> {
  await requireAuth();
  const supabase = await createClient();

  // Fetch current bike status for transition validation
  const { data: bike, error: fetchError } = await supabase
    .from("bike_inventory")
    .select("status")
    .eq("id", bikeId)
    .single();

  if (fetchError) {
    throw new ActionError("Failed to fetch bike status", "DATABASE");
  }

  try {
    const currentStatus = bike?.status ?? null;
    if (currentStatus !== null) {
      assertValidBikeStatus(currentStatus);
    }
    assertValidBikeStatusTransition(currentStatus, status);
  } catch (e) {
    if (e instanceof ContractError) throw new ActionError(e.message, "VALIDATION");
    throw e;
  }

  const { error } = await supabase
    .from("bike_inventory")
    .update({
      status,
      notes: notes || null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", bikeId);

  if (error) {
    throw new ActionError(error.message, "DATABASE");
  }
}

export async function updateRentalStatus(rentalId: string, status: RentalStatus): Promise<void> {
  await requireAuth();
  const supabase = await createClient();

  // Fetch current rental status for transition validation
  const { data: rental, error: fetchError } = await supabase
    .from("bike_rentals")
    .select("status")
    .eq("id", rentalId)
    .single();

  if (fetchError) {
    throw new ActionError("Failed to fetch rental status", "DATABASE");
  }

  try {
    const currentStatus = rental?.status ?? null;
    if (currentStatus !== null) {
      assertValidRentalStatus(currentStatus);
    }
    assertValidRentalStatusTransition(currentStatus, status);
  } catch (e) {
    if (e instanceof ContractError) throw new ActionError(e.message, "VALIDATION");
    throw e;
  }

  const { error } = await supabase
    .from("bike_rentals")
    .update({
      status,
      updated_at: new Date().toISOString(),
    })
    .eq("id", rentalId);

  if (error) {
    throw new ActionError(error.message, "DATABASE");
  }
}

export async function nudgeUnansweredBikeInterest(): Promise<{ sent: number; failed: number }> {
  const user = await requireAuth();
  const supabase = await createClient();
  await requireAdminProfile(supabase, user.id);

  const year = new Date().getFullYear();
  const { data, error: listError } = await supabase
    .from("member_camp_years")
    .select(`
          user_id,
          transport_mode,
          shelter_wizard_done,
          profiles!member_camp_years_user_id_fkey!inner(name, email, first_name, last_name, phone, emergency_contact_name, emergency_contact_phone, dietary_restrictions, tshirt_size, onboarding_password_done)
        `)
    .eq("year", year)
    .is("wants_bike_rental", null)
    // Only nudge members who have answered attendance — otherwise the
    // email link routes them to the attendance gate and they can't reach
    // the bike-interest survey.
    .not("attendance_response", "is", null)
    .neq("attendance_response", "not_attending")
    .not("transport_mode", "is", null)
    // shelter_wizard_done is filtered in code below — a confirmed shelter
    // assignment also bypasses the wizard in the member layout, so we
    // must allow either path here to match the actual portal gate.
    .eq("profiles.onboarding_password_done", true)
    .not("profiles.first_name", "is", null)
    .not("profiles.last_name", "is", null)
    .not("profiles.phone", "is", null)
    .not("profiles.emergency_contact_name", "is", null)
    .not("profiles.emergency_contact_phone", "is", null)
    .not("profiles.dietary_restrictions", "eq", "{}")
    .not("profiles.tshirt_size", "is", null);

  if (listError) {
    logError(new Error(listError.message), {
      action: "nudgeUnansweredBikeInterest.list",
      extra: { year, code: (listError as { code?: string }).code },
    });
    throw new ActionError("Couldn't load bike-interest responses. Please try again.", "DATABASE");
  }

  const [confirmedShelterUserIds, fullySigned] = await Promise.all([
    loadConfirmedShelterUserIds(supabase, year, "nudgeUnansweredBikeInterest.shelterAssignments"),
    loadFullySignedUserIds(supabase, year, "nudgeUnansweredBikeInterest.fullySignedDocuments"),
  ]);
  const rows = ((data ?? []) as unknown as NudgeRow[]).filter((r) => {
    const shelterOk = r.shelter_wizard_done === true || confirmedShelterUserIds.has(r.user_id);
    // Mirror the member layout's DocumentSigningGate: skip anyone with
    // unsigned required docs since the email link would route them to
    // the doc-signing gate instead of the bike-interest survey.
    const docsOk = !fullySigned.hasRequiredDocs || fullySigned.fullySigned.has(r.user_id);
    return shelterOk && docsOk;
  });

  const sendOne = async (row: NudgeRow): Promise<"sent" | "failed"> => {
    const email = row.profiles?.email;
    if (!email) return "failed";
    const firstName = row.profiles?.first_name?.trim() || "there";
    try {
      const result = await sendEmail({
        to: email,
        subject: "Will you want a camp bike?",
        react: BikeInterestNudgeEmail({ firstName }),
        memberId: row.user_id,
        emailType: "member_logistics_notification",
      });
      if (result.success) return "sent";
      logError(new Error(result.error ?? "sendEmail failed"), {
        action: "nudgeUnansweredBikeInterest.send",
        userId: row.user_id,
      });
      return "failed";
    } catch (err) {
      logError(err, { action: "nudgeUnansweredBikeInterest.send", userId: row.user_id });
      return "failed";
    }
  };

  let sent = 0;
  let failed = 0;
  for (let i = 0; i < rows.length; i += NUDGE_EMAIL_BATCH_SIZE) {
    const batch = rows.slice(i, i + NUDGE_EMAIL_BATCH_SIZE);
    const results = await Promise.allSettled(batch.map(sendOne));
    for (const r of results) {
      if (r.status === "fulfilled" && r.value === "sent") sent++;
      else failed++;
    }
  }

  return { sent, failed };
}

/**
 * Email an interested member a link to book their own bike. DustJunkie's
 * reservation flow now collects the member's billing details and waiver
 * acceptance directly, so an admin can't reserve on their behalf — instead we
 * nudge the member to complete the booking in their own portal.
 */
export async function sendBikeBookingLink(userId: string): Promise<{ sent: true }> {
  const user = await requireAuth();
  const supabase = await createClient();
  await requireAdminProfile(supabase, user.id);

  const { data: profile, error: profileError } = await getProfileById(supabase, userId, PROFILE_FIELDS.forEmail);
  // A "no row" result is a permanent not-found, not a transient DB failure —
  // distinguish the two (and a genuinely missing email) so the admin sees an
  // accurate message. Log the raw error so its Supabase code survives.
  if (profileError && !isNoRowForSingle(profileError)) {
    logError(profileError, { action: "sendBikeBookingLink.profile", userId });
    throw new ActionError("Couldn't load that member's profile. Try again.", "DATABASE");
  }
  if (!profile) {
    throw new NotFoundError("Member profile", userId);
  }
  const email = profile.email;
  if (!email) {
    throw new ValidationError("That member has no email address on file.");
  }
  const firstName = profile?.first_name?.trim() || "there";

  const result = await sendEmail({
    to: email,
    subject: "Book your camp bike",
    react: BikeBookingLinkEmail({ firstName }),
    memberId: userId,
    emailType: "member_logistics_notification",
  });
  if (!result.success) {
    logError(new Error(result.error ?? "sendEmail failed"), { action: "sendBikeBookingLink.send", userId });
    throw new ActionError("Couldn't send the booking link. Try again.", "UNKNOWN");
  }

  return { sent: true };
}
