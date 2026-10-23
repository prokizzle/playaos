import { sendEmail } from "@/lib/email/client";
import { ShelterPayerRequestEmail } from "@/lib/email/templates/ShelterPayerRequestEmail";
import { logError } from "@/lib/errors/logger";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import type { TablesInsert, TablesUpdate } from "@/types/database";

type ShelterAssignmentInsert = TablesInsert<"shelter_assignments">;
type ShelterAssignmentUpdate = TablesUpdate<"shelter_assignments">;
const shelterWizardDonePayload = (userId: string, year: number) => ({
  user_id: userId,
  year,
  shelter_wizard_done: true,
});

export async function requestPayerLegacy(userId: string, payerUserId: string, currentYear: number) {
  const supabase = await createClient();
  const serviceClient = createServiceClient();

  // Check if payer already has a shelter this year
  const { data: existingShelter, error: shelterLookupError } = await supabase
    .from("shelters")
    .select("id")
    .eq("owner_user_id", payerUserId)
    .eq("year", currentYear)
    .maybeSingle();

  if (shelterLookupError) throw shelterLookupError;

  if (existingShelter) {
    return { existingShelterId: existingShelter.id } as const;
  }

  // Check for existing pending request (idempotency guard)
  const { data: existingRequest } = await supabase
    .from("shelter_assignments")
    .select("id")
    .eq("user_id", userId)
    .eq("requested_payer_user_id", payerUserId)
    .eq("status", "pending")
    .maybeSingle();

  if (existingRequest) {
    return { existingShelterId: null } as const;
  }

  // Create pre-shelter pending assignment
  const assignmentPayload: ShelterAssignmentInsert = {
    user_id: userId,
    requested_payer_user_id: payerUserId,
    is_owner: false,
    status: "pending",
  };
  const { error: assignmentError } = await supabase.from("shelter_assignments").insert(assignmentPayload);
  if (assignmentError) throw assignmentError;

  // Mark wizard done — the member's part is complete
  const wizardPayload = shelterWizardDonePayload(userId, currentYear);
  const { error: wizardError } = await supabase.from("member_camp_years").upsert(wizardPayload, {
    onConflict: "user_id,year",
  });
  if (wizardError) throw wizardError;

  // Send email to payer (best-effort)
  try {
    const { data: requesterProfile } = await serviceClient.from("profiles").select("name").eq("id", userId).single();

    const { data: payerProfile } = await serviceClient
      .from("profiles")
      .select("name, email")
      .eq("id", payerUserId)
      .single();

    if (payerProfile?.email) {
      await sendEmail({
        to: payerProfile.email,
        subject: `${requesterProfile?.name ?? "Someone"} wants to join your RV`,
        react: ShelterPayerRequestEmail({
          payerName: payerProfile.name ?? "Camp Mate",
          requesterName: requesterProfile?.name ?? "A member",
          year: currentYear,
        }),
        emailType: "shelter_payer_request",
        memberId: payerUserId,
      });
    }
  } catch (err) {
    logError(err, {
      action: "requestPayerShelter",
      extra: { step: "email", payerUserId },
    });
  }

  return { existingShelterId: null } as const;
}

export async function resolvePayerRequestsLegacy(
  userId: string,
  shelterId: string,
  decisions: Array<{ assignmentId: string; approved: boolean }>,
) {
  const supabase = await createClient();

  for (const { assignmentId, approved } of decisions) {
    if (approved) {
      const assignmentPayload: ShelterAssignmentUpdate = {
        shelter_id: shelterId,
        requested_payer_user_id: null,
        status: "confirmed",
      };
      const { error } = await supabase
        .from("shelter_assignments")
        .update(assignmentPayload)
        .eq("id", assignmentId)
        .eq("requested_payer_user_id", userId);
      if (error) throw error;
    } else {
      const { error } = await supabase
        .from("shelter_assignments")
        .delete()
        .eq("id", assignmentId)
        .eq("requested_payer_user_id", userId);
      if (error) throw error;
    }
  }
}

export async function pendingPayerRequestsLegacy(userId: string) {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("shelter_assignments")
    .select("id, user_id, user:profiles!user_id(name)")
    .eq("requested_payer_user_id", userId)
    .eq("status", "pending");

  if (error) {
    logError(error, { action: "getPendingPayerRequests" });
    return [];
  }

  return (data ?? []).map((row) => ({
    assignmentId: row.id,
    userId: row.user_id,
    name: Array.isArray(row.user)
      ? (row.user[0]?.name ?? "Unknown")
      : ((row.user as { name: string | null } | null)?.name ?? "Unknown"),
  }));
}
