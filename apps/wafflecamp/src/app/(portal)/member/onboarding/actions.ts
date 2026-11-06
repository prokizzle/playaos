"use server";

import { invalidate } from "@/lib/cache";
import { assertValidAttendanceResponse } from "@/lib/contracts";
import { ValidationError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import { logError } from "@/lib/errors/logger";
import { resolveBackend } from "@/lib/playaos/flag";
import { requirePlayaosMember } from "@/lib/playaos/request";
import type { AttendanceResponse } from "@/lib/queries/camp-years";
import { createClient } from "@/lib/supabase/server";
import type { Enums, TablesInsert, TablesUpdate } from "@/types/database";

async function onboardingYear(domains: Awaited<ReturnType<typeof requirePlayaosMember>>["domains"]) {
  return resolveBackend("onboarding") === "playaos"
    ? (await domains.memberPortal.getOnboarding()).year
    : new Date().getFullYear();
}

type TransportMode = Enums<"transport_mode">;
type MemberCampYearInsert = TablesInsert<"member_camp_years">;
type ProfileUpdate = TablesUpdate<"profiles">;

const TRANSPORT_MODE_SET: Record<TransportMode, true> = {
  personal_vehicle: true,
  rv: true,
  burner_bus: true,
  rideshare: true,
  other: true,
  burner_air: true,
  private_plane: true,
};

function isTransportMode(value: string): value is TransportMode {
  return Object.hasOwn(TRANSPORT_MODE_SET, value);
}

function parseTransportMode(value: string): TransportMode {
  if (isTransportMode(value)) {
    return value;
  }
  throw new ValidationError("Please select a valid transport mode");
}

function shelterWizardDonePayload(userId: string, year: number): MemberCampYearInsert {
  return { user_id: userId, year, shelter_wizard_done: true };
}

export interface RequiredProfileFields {
  first_name: string;
  last_name: string;
  phone: string;
  emergency_contact_name: string;
  emergency_contact_phone: string;
  /** Absent when the gate does not ask for it; the stored value is left unchanged. */
  dietary_restrictions?: string[];
  /** Absent when the gate does not ask for it; the stored value is left unchanged. */
  tshirt_size?: string;
  transport_mode: string;
}

export async function updateRequiredFields(data: RequiredProfileFields) {
  return withErrorHandling(
    async () => {
      if (resolveBackend("onboarding") === "playaos") {
        const { domains, member } = await requirePlayaosMember();
        await domains.onboarding.updateState(member.id, {
          firstName: data.first_name,
          lastName: data.last_name,
          phone: data.phone,
          emergencyContactName: data.emergency_contact_name,
          emergencyContactPhone: data.emergency_contact_phone,
          dietaryRestrictions: data.dietary_restrictions,
          tshirtSize: data.tshirt_size,
          transportMode: parseTransportMode(data.transport_mode),
        });
        invalidate.memberProfile();
        return;
      }
      const user = await requireAuth();
      const supabase = await createClient();
      const currentYear = new Date().getFullYear();
      const profilePayload: ProfileUpdate = {
        first_name: data.first_name,
        last_name: data.last_name,
        phone: data.phone,
        emergency_contact_name: data.emergency_contact_name,
        emergency_contact_phone: data.emergency_contact_phone,
        dietary_restrictions: data.dietary_restrictions,
        tshirt_size: data.tshirt_size,
      };
      const campYearPayload: MemberCampYearInsert = {
        user_id: user.id,
        year: currentYear,
        transport_mode: parseTransportMode(data.transport_mode),
      };

      // Profile fields and year-scoped fields are written in parallel
      const [profileResult, campYearResult] = await Promise.all([
        supabase.from("profiles").update(profilePayload).eq("id", user.id),
        supabase.from("member_camp_years").upsert(campYearPayload, {
          onConflict: "user_id,year",
        }),
      ]);

      if (profileResult.error) throw profileResult.error;
      if (campYearResult.error) throw campYearResult.error;

      invalidate.memberProfile();
    },
    { action: "updateRequiredFields" },
  );
}

export async function setPasswordAndMarkDone(password: string) {
  return withErrorHandling(
    async () => {
      if (password.length < 8) {
        throw new ValidationError("Password must be at least 8 characters");
      }
      if (resolveBackend("onboarding") === "playaos") {
        await requirePlayaosMember();
        throw new ValidationError("Manage your password in PlayaOS account settings.");
      }
      const user = await requireAuth();
      const supabase = await createClient();

      const { error: authError } = await supabase.auth.updateUser({ password });
      if (authError) {
        // "Same password" means the user already has this password — treat as success and dismiss the gate
        const isSamePassword = authError.message?.toLowerCase().includes("should be different");
        if (!isSamePassword) {
          throw new ValidationError(
            "We couldn't update your password. Please check it and try again, or contact support if the problem continues.",
          );
        }
      }

      const profilePayload: ProfileUpdate = { onboarding_password_done: true };
      const { error: profileError } = await supabase.from("profiles").update(profilePayload).eq("id", user.id);
      if (profileError) {
        logError(profileError, { action: "setPasswordAndMarkDone", extra: { step: "profile_update" } });
        throw new Error("Password saved, but we couldn't update your profile. Please try again or contact support.");
      }

      invalidate.memberProfile();
    },
    { action: "setPasswordAndMarkDone" },
  );
}

export async function skipPasswordGate() {
  return withErrorHandling(
    async () => {
      if (resolveBackend("onboarding") === "playaos") {
        const { domains, member } = await requirePlayaosMember();
        await domains.onboarding.updateState(member.id, { onboardingPasswordDone: true });
        invalidate.memberProfile();
        return;
      }
      const user = await requireAuth();
      const supabase = await createClient();

      const profilePayload: ProfileUpdate = { onboarding_password_done: true };
      const { error } = await supabase.from("profiles").update(profilePayload).eq("id", user.id);
      if (error) throw error;

      invalidate.memberProfile();
    },
    { action: "skipPasswordGate" },
  );
}

export async function markShelterWizardDone() {
  return withErrorHandling(
    async () => {
      if (resolveBackend("onboarding") === "playaos") {
        const { domains, member } = await requirePlayaosMember();
        await domains.onboarding.updateState(member.id, { shelterWizardDone: true });
        invalidate.memberProfile();
        return;
      }
      const user = await requireAuth();
      const supabase = await createClient();
      const currentYear = new Date().getFullYear();
      const campYearPayload = shelterWizardDonePayload(user.id, currentYear);

      const { error } = await supabase.from("member_camp_years").upsert(campYearPayload, {
        onConflict: "user_id,year",
      });
      if (error) throw error;

      invalidate.memberProfile();
    },
    { action: "markShelterWizardDone" },
  );
}

export interface CreateShelterInput {
  name: string;
  shelter_type: string;
  max_occupants: number;
  hasSpaceForOthers?: boolean;
}

export async function createShelterAndMarkWizardDone(data: CreateShelterInput) {
  return withErrorHandling(
    async () => {
      const { domains, member } = await requirePlayaosMember();
      const result = await domains.shelters.createWizardShelter(member.id, data, await onboardingYear(domains));
      invalidate.memberProfile();
      return result;
    },
    { action: "createShelterAndMarkWizardDone" },
  );
}

export interface RvShelterData {
  name: string;
  rv_length_ft: number;
  rv_amperage: 30 | 50;
  max_occupants: number;
  rv_dues_payer_user_id: string | null; // null = current user is payer
  mate_user_ids: string[];
  hasSpaceForOthers?: boolean;
  askingPrice?: number | null;
}

export async function createRvShelterAndMarkWizardDone(data: RvShelterData) {
  return withErrorHandling(
    async () => {
      const { domains, member } = await requirePlayaosMember();
      const result = await domains.shelters.createWizardRvShelter(member.id, data, await onboardingYear(domains));
      invalidate.memberProfile();
      return result;
    },
    { action: "createRvShelterAndMarkWizardDone" },
  );
}

export async function searchShelters(
  query: string,
): Promise<
  Array<{ id: string; name: string; shelter_type: string; owner_name: string | null; current_occupants: number }>
> {
  const { domains } = await requirePlayaosMember();
  return domains.shelters.search(query, await onboardingYear(domains));
}

export async function requestJoinShelter(shelterId: string) {
  return withErrorHandling(
    async () => {
      const { domains, member } = await requirePlayaosMember();
      await domains.shelters.requestJoin(member.id, shelterId);
    },
    { action: "requestJoinShelter" },
  );
}

export async function searchMembers(query: string): Promise<Array<{ id: string; name: string }>> {
  const { domains, member } = await requirePlayaosMember();
  return domains.shelters.searchMembers(member.id, query);
}

export async function requestPayerShelter(payerUserId: string) {
  return withErrorHandling(
    async () => {
      const { domains, member } = await requirePlayaosMember();
      const result = await domains.shelters.requestPayer(member.id, payerUserId, await onboardingYear(domains));
      invalidate.memberProfile();
      return result;
    },
    { action: "requestPayerShelter" },
  );
}

export async function getPendingPayerRequests(): Promise<
  Array<{ assignmentId: string; userId: string; name: string }>
> {
  const { domains, member } = await requirePlayaosMember();
  return domains.shelters.pendingPayerRequests(member.id, await onboardingYear(domains));
}

export async function resolvePendingPayerRequests(
  shelterId: string,
  decisions: Array<{ assignmentId: string; approved: boolean }>,
) {
  return withErrorHandling(
    async () => {
      const { domains, member } = await requirePlayaosMember();
      const result = await domains.shelters.resolvePayerRequests(member.id, shelterId, decisions);
      invalidate.memberProfile();
      return result;
    },
    { action: "resolvePendingPayerRequests" },
  );
}

export async function setAttendanceResponse(response: AttendanceResponse) {
  return withErrorHandling(
    async () => {
      assertValidAttendanceResponse(response);
      if (resolveBackend("onboarding") === "playaos") {
        const { domains, member } = await requirePlayaosMember();
        await domains.onboarding.updateState(member.id, {
          attendanceResponse: response,
        });
        invalidate.memberProfile();
        return;
      }
      const user = await requireAuth();
      const supabase = await createClient();
      const currentYear = new Date().getFullYear();
      const campYearPayload: MemberCampYearInsert = {
        user_id: user.id,
        year: currentYear,
        attendance_response: response,
      };

      const { error } = await supabase.from("member_camp_years").upsert(campYearPayload, {
        onConflict: "user_id,year",
      });

      if (error) throw error;

      invalidate.memberProfile();
    },
    { action: "setAttendanceResponse" },
  );
}
