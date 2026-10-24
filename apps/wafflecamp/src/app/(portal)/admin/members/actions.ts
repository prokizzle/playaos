"use server";

import { ApiClientError } from "@playaos/api-client";
import { z } from "zod";

import { buildCampYearPayload, buildProfileUpdatePayload } from "@/app/(portal)/member/profile/profile-form.helpers";
import type { ProfileFormData } from "@/app/(portal)/member/profile/profile-form.schema";
import { EVENTS, identifyFromDb, track } from "@/lib/analytics";
import { ADMIN_ROLES, isSuperAdmin } from "@/lib/auth/abilities";
import { profileHasAdminPortalAccess } from "@/lib/auth/admin-portal-access";
import { invalidate } from "@/lib/cache";
import { assertValidProfileStatus, assertValidProfileTransition, type ProfileStatus } from "@/lib/contracts";
import { type AttendanceResponse, assertValidAttendanceResponse } from "@/lib/contracts/attendance";
import { ActionError, AuthError, NotFoundError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth, unwrapMutation } from "@/lib/errors/helpers";
import { logError, logInfo } from "@/lib/errors/logger";
import type { Result } from "@/lib/errors/result";
import { adminMemberRoleInput, adminMemberStatusInput } from "@/lib/playaos/domains/admin-member-input";
import { toApiProfilePatch } from "@/lib/playaos/domains/self-profile";
import { resolveBackend } from "@/lib/playaos/flag";
import { requirePlayaosAdmin } from "@/lib/playaos/request";
import { PROFILE_FIELDS, getProfileById as queryProfileById } from "@/lib/queries";
import { BIKE_TYPES } from "@/lib/queries/bike-interest";
import { upsertCampYear } from "@/lib/queries/camp-years";
import { cleanupProfileForeignKeys } from "@/lib/queries/profile-cleanup";
import { requireAdminProfile, requireAdminProfileWithRoles } from "@/lib/queries/profiles";
import { buildIlikeOrFilter, MEMBER_SEARCH_COLUMNS } from "@/lib/supabase/search-filter";
import { createServiceClient } from "@/lib/supabase/server";
import type { Json } from "@/types/database";

async function adminApiContext() {
  const domains = await requirePlayaosAdmin();
  const member = await domains.session.getCurrentMember();
  if (!member) throw new AuthError();
  return { domains, member };
}

type ServiceClient = ReturnType<typeof createServiceClient>;

/**
 * Authorizes the caller as a full admin and returns a service client.
 *
 * Every action in this file reaches the database through `createServiceClient()`,
 * which bypasses RLS entirely, so an in-action check is the only authorization
 * on the path. Two upstream gates look like they cover this, and neither does:
 *
 *  - `src/proxy.ts` -> `updateSession()` redirects `/admin/*` requests from users
 *    without portal access. But it gates by *pathname*, and a server action POSTs
 *    to whatever route the client is currently on — so an action invoked from a
 *    `/member/*` page is matched against the `/member` rule, not the `/admin` one.
 *  - The admin route-group layout redirects non-admins, but that is render-time
 *    page protection and never runs for an action invocation.
 *
 * Independently of both: the portal gate admits anyone `profileHasAdminPortalAccess`
 * accepts, which includes a profile whose `role` is still "member" but which holds
 * any scoped entry in `admin_roles` (finance, operations, membership, scholarship)
 * or `is_developer`. `requireAdminProfile` is stricter — it demands role
 * admin|super_admin — so without it a scoped admin could reach every action here,
 * including the role-granting one.
 *
 * The requirement this expresses: any action here reaching the database through
 * a service client must make an explicit admin check before its first query,
 * read-only ones included. This helper is the shared way to do that, not the
 * only one — updateAttendanceResponse calls requireAdminProfile inline, which
 * satisfies the same requirement.
 */
async function requireAdminCaller(): Promise<{ userId: string; supabase: ServiceClient }> {
  const user = await requireAuth();
  const supabase = createServiceClient();
  await requireAdminProfile(supabase, user.id);
  return { userId: user.id, supabase };
}

/**
 * Non-throwing variant for the actions here that predate `withErrorHandling` and
 * return `{ error }` / `{ success }` instead of `Result<T>`. Callers of those
 * actions read `.error`, so a thrown ForbiddenError would surface as an unhandled
 * server error rather than a denial.
 */
async function adminCallerOrError(): Promise<{ userId: string; supabase: ServiceClient } | { error: string }> {
  try {
    return await requireAdminCaller();
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Admin access required" };
  }
}

export async function getProfiles(filters?: {
  role?: string;
  status?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}) {
  // Reads the whole member directory (names, emails, phones), so it is gated just
  // like the mutations. Previously this ran with no authentication check at all.
  if (resolveBackend("members") === "playaos") {
    try {
      const domains = await requirePlayaosAdmin();
      const result = await domains.members.listAdmin({
        includeAllRoles: !filters?.role || filters.role === "all",
        includeAllStatuses: !filters?.status || filters.status === "all",
        role: filters?.role,
        status: filters?.status,
        search: filters?.search,
        limit: filters?.pageSize ?? 20,
        offset: (filters?.page ?? 0) * (filters?.pageSize ?? 20),
        sortBy: "createdAt",
        sortOrder: "desc",
      });
      return {
        data: result.members.map((row) => ({
          id: row.id,
          name: row.name,
          email: row.email,
          phone: row.phone,
          role: row.role,
          status: row.status,
          admin_roles: row.adminRoles,
          invited_at: row.invitedAt,
          created_at: row.createdAt,
        })),
        total: result.total,
      };
    } catch (error) {
      logError(error, { action: "getProfiles" });
      return { data: [], total: 0 };
    }
  }
  const caller = await adminCallerOrError();
  if ("error" in caller) {
    // The empty result is indistinguishable from a genuinely empty directory or
    // a query failure, so log the denial — otherwise an unauthorized caller
    // probing this action leaves no trace at all.
    logError(new Error(`getProfiles denied: ${caller.error}`), { action: "getProfiles.denied" });
    return { data: [], total: 0 };
  }
  const { supabase } = caller;

  const page = filters?.page ?? 0;
  const pageSize = filters?.pageSize ?? 20;
  const from = page * pageSize;
  const to = from + pageSize - 1;

  let query = supabase
    .from("profiles")
    .select("id, name, email, phone, role, status, admin_roles, invited_at, created_at", {
      count: "exact",
    })
    .order("created_at", { ascending: false })
    .range(from, to);

  if (filters?.role && filters.role !== "all") {
    query = query.eq("role", filters.role);
  }

  if (filters?.status && filters.status !== "all") {
    query = query.eq("status", filters.status);
  }

  if (filters?.search) {
    query = query.or(buildIlikeOrFilter(MEMBER_SEARCH_COLUMNS, filters.search));
  }

  const { data, error, count } = await query;

  if (error) {
    logError(error, { action: "getProfiles" });
    return { data: [], total: 0 };
  }

  return { data: data ?? [], total: count ?? 0 };
}

// Keep the old function name as an alias for backward compatibility
export const getMembers = getProfiles;

/** Profile roles that confer admin access, and so may only be granted by a super admin. */
const ESCALATING_ROLES = new Set(["admin", "super_admin"]);

/**
 * True when this profile currently holds admin-conferring privilege by any route.
 *
 * Throws rather than returning false when the lookup fails. This value decides
 * whether a super-admin check runs, so swallowing the error would make the
 * check fail OPEN: during a database blip, a plain admin's demotion of a peer
 * would sail through ungated. An unreadable target must be treated as
 * "possibly an admin", not "not an admin".
 */
async function targetHoldsAdminPrivilege(supabase: ServiceClient, profileId: string): Promise<boolean> {
  const { data, error } = await queryProfileById(supabase, profileId, "id, role, admin_roles, is_developer");

  if (error) {
    throw new Error(`Could not read the target profile's privilege: ${error.message}`);
  }
  if (!data) {
    throw new NotFoundError("Profile", profileId);
  }

  const target = data as unknown as {
    role: string | null;
    admin_roles: unknown;
    is_developer?: boolean | null;
  } | null;
  return profileHasAdminPortalAccess(target);
}

export async function updateProfileRole(profileId: string, role: string) {
  if (resolveBackend("members") === "playaos") {
    try {
      const { domains, member } = await adminApiContext();
      await domains.members.adminOperation({ action: "role", profileId, role: adminMemberRoleInput.parse(role) });
      invalidate.adminProfiles();
      identifyFromDb(profileId);
      track(member.id, EVENTS.PROFILE_ROLE_UPDATED, { profileId, role });
      return { success: true };
    } catch (error) {
      return { error: error instanceof Error ? error.message : "Member update failed" };
    }
  }
  const caller = await adminCallerOrError();
  if ("error" in caller) return { error: caller.error };
  const { userId, supabase } = caller;

  // Super admin is required to move privilege in EITHER direction.
  //
  // Granting is the obvious half: handing out "admin" mints a peer. Revoking is
  // the half that is easy to miss — testing only the incoming value leaves
  // updateProfileRole(<any admin>, "member") ungated, and since both
  // requireAdminProfile and defineAbilitiesFor key off the role column, that one
  // call locks the victim out of the admin portal entirely. An admin who can
  // demote every peer is an admin who can take the camp over.
  //
  // So check the target's CURRENT privilege as well as the incoming role.
  //
  // Wrapped because both helpers throw: this action predates withErrorHandling
  // and returns { error }, so an escaping exception would surface as an
  // unhandled server error instead of a denial. Failing closed here is the
  // point — if we cannot establish the target's privilege, we refuse.
  const isEscalating = ESCALATING_ROLES.has(role);
  try {
    const isDemotingAnAdmin = !isEscalating && (await targetHoldsAdminPrivilege(supabase, profileId));

    if (isEscalating || isDemotingAnAdmin) {
      const { adminRoles, isDeveloper } = await requireAdminProfileWithRoles(supabase, userId);
      if (!isSuperAdmin(adminRoles, isDeveloper)) {
        return {
          error: isEscalating
            ? "Only super admins can grant an admin role"
            : "Only super admins can remove another admin's access",
        };
      }
    }
  } catch (err) {
    logError(err, { action: "updateProfileRole.privilegeCheck", extra: { profileId } });
    return { error: "Could not verify permissions for this change. No change was made." };
  }

  const { error } = await supabase.from("profiles").update({ role }).eq("id", profileId);

  if (error) {
    return { error: error.message };
  }

  invalidate.adminProfiles();
  identifyFromDb(profileId);
  track(userId, EVENTS.PROFILE_ROLE_UPDATED, { profileId, role });
  return { success: true };
}

// Alias for backward compatibility
export const updateMemberRole = updateProfileRole;

export async function updateProfileStatus(profileId: string, status: string) {
  if (resolveBackend("members") === "playaos") {
    try {
      const { domains, member } = await adminApiContext();
      await domains.members.adminOperation({
        action: "status",
        profileId,
        status: adminMemberStatusInput.parse(status),
      });
      invalidate.adminProfiles();
      identifyFromDb(profileId);
      track(member.id, EVENTS.PROFILE_STATUS_UPDATED, { profileId, status });
      return { success: true };
    } catch (error) {
      return { error: error instanceof Error ? error.message : "Member update failed" };
    }
  }
  const caller = await adminCallerOrError();
  if ("error" in caller) return { error: caller.error };
  const { userId, supabase } = caller;

  // Contract: Validate the target status is a known value
  try {
    assertValidProfileStatus(status);
  } catch {
    return { error: `Invalid status: ${status}` };
  }

  // Fetch current status to validate the transition
  const { data: profile } = await queryProfileById(supabase, profileId, "status");

  if (!profile) {
    return { error: "Profile not found" };
  }

  // Contract: Validate status transition
  try {
    assertValidProfileTransition(profile.status as ProfileStatus, status);
  } catch (e) {
    return { error: (e as Error).message };
  }

  const { error } = await supabase.from("profiles").update({ status }).eq("id", profileId);

  if (error) {
    return { error: error.message };
  }

  invalidate.adminProfiles();
  identifyFromDb(profileId);
  track(userId, EVENTS.PROFILE_STATUS_UPDATED, { profileId, status });
  return { success: true };
}

// Alias for backward compatibility
export const updateMemberStatus = updateProfileStatus;

export async function updateAttendanceResponse(profileId: string, attendanceResponse: AttendanceResponse | null) {
  return withErrorHandling(
    async () => {
      if (resolveBackend("members") === "playaos") {
        const { domains, member } = await adminApiContext();
        if (attendanceResponse !== null) assertValidAttendanceResponse(attendanceResponse);
        await domains.members.adminOperation({
          action: "attendance",
          profileId,
          attendanceResponse,
          year: await domains.members.getSelfProfileYear(),
        });
        invalidate.adminProfiles();
        identifyFromDb(profileId);
        track(member.id, EVENTS.PROFILE_UPDATED_ADMIN, { profileId });
        return;
      }

      const user = await requireAuth();

      const supabase = createServiceClient();
      await requireAdminProfile(supabase, user.id);

      if (attendanceResponse !== null) {
        assertValidAttendanceResponse(attendanceResponse);
      }

      const currentYear = new Date().getFullYear();

      const { data: before } = await supabase
        .from("member_camp_years")
        .select("attendance_response")
        .eq("user_id", profileId)
        .eq("year", currentYear)
        .maybeSingle();

      const upsertResult = await upsertCampYear(supabase, profileId, currentYear, {
        attendance_response: attendanceResponse,
      });

      if (upsertResult.error) {
        throw new Error(upsertResult.error.message);
      }

      const previousValue = (before as { attendance_response?: string | null } | null)?.attendance_response ?? null;
      if (previousValue !== attendanceResponse) {
        const { error: auditError } = await supabase.from("profile_edit_logs").insert({
          profile_id: profileId,
          editor_user_id: user.id,
          changes: { attendance_response: { from: previousValue, to: attendanceResponse } } as Record<string, Json>,
        });
        if (auditError) {
          logError(new Error(auditError.message), {
            action: "updateAttendanceResponse.auditLog",
            extra: { profileId },
          });
        }
      }

      invalidate.adminProfiles();
      identifyFromDb(profileId);
      track(user.id, EVENTS.PROFILE_UPDATED_ADMIN, { profileId });
    },
    { action: "updateAttendanceResponse" },
  );
}

export async function updateProfile(
  profileId: string,
  data: { first_name?: string; last_name?: string; phone?: string | null },
) {
  if (resolveBackend("members") === "playaos") {
    try {
      const { domains, member } = await adminApiContext();
      if (Object.values(data).some((value) => value !== undefined))
        await domains.members.adminOperation({
          action: "profile",
          profileId,
          profile: { firstName: data.first_name, lastName: data.last_name, phone: data.phone },
        });
      invalidate.adminProfiles();
      identifyFromDb(profileId);
      track(member.id, EVENTS.PROFILE_UPDATED_ADMIN, { profileId });
      return { success: true };
    } catch (error) {
      return { error: error instanceof Error ? error.message : "Member update failed" };
    }
  }
  const caller = await adminCallerOrError();
  if ("error" in caller) return { error: caller.error };
  const { userId, supabase } = caller;

  const updates: { first_name?: string; last_name?: string; phone?: string | null } = {};
  if (data.first_name !== undefined) updates.first_name = data.first_name;
  if (data.last_name !== undefined) updates.last_name = data.last_name;
  if (data.phone !== undefined) updates.phone = data.phone;

  if (Object.keys(updates).length === 0) {
    return { success: true };
  }

  const { error } = await supabase.from("profiles").update(updates).eq("id", profileId);

  if (error) {
    return { error: error.message };
  }

  invalidate.adminProfiles();
  identifyFromDb(profileId);
  track(userId, EVENTS.PROFILE_UPDATED_ADMIN, { profileId });
  return { success: true };
}

export async function updateAdminRoles(profileId: string, adminRoles: string[]) {
  // The super_admin branch below already existed, but it only fires when granting
  // super_admin — without this baseline check any authenticated user could grant
  // themselves every other admin role.
  if (resolveBackend("members") === "playaos") {
    try {
      const { domains } = await adminApiContext();
      await domains.members.adminOperation({
        action: "admin_roles",
        profileId,
        adminRoles: z.array(z.enum(ADMIN_ROLES)).parse(adminRoles),
      });
      invalidate.adminProfiles();
      return { success: true };
    } catch (error) {
      return { error: error instanceof Error ? error.message : "Member update failed" };
    }
  }
  const caller = await adminCallerOrError();
  if ("error" in caller) return { error: caller.error };
  const { userId, supabase } = caller;

  // Validate role values against the allowed set
  const invalidRoles = adminRoles.filter((r) => !ADMIN_ROLES.includes(r as (typeof ADMIN_ROLES)[number]));
  if (invalidRoles.length > 0) {
    return { error: `Invalid admin roles: ${invalidRoles.join(", ")}` };
  }

  // Only super admins can grant or revoke super_admin.
  //
  // The incoming array is not enough to decide that. This is a full replacement
  // write, so updateAdminRoles(<a super admin>, ["finance"]) — or [] — carries no
  // "super_admin" string, skips a check that only inspects the argument, and
  // silently strips the target's super_admin. Since migration 00191 collapsed
  // role='super_admin' into admin_roles, that array IS where super-adminness
  // lives, making the revoke path the more damaging of the two.
  const grantsSuperAdmin = adminRoles.includes("super_admin");

  try {
    // Ignoring this error would fail OPEN: an unreadable target yields an empty
    // role list, revokesSuperAdmin computes false, and the strip proceeds
    // ungated. Refuse instead.
    const { data: targetRow, error: targetError } = await queryProfileById(supabase, profileId, "id, admin_roles");
    if (targetError) {
      throw new Error(`Could not read the target profile's admin roles: ${targetError.message}`);
    }
    if (!targetRow) {
      throw new NotFoundError("Profile", profileId);
    }

    const rawRoles = (targetRow as unknown as { admin_roles: unknown }).admin_roles;
    const targetRoles = Array.isArray(rawRoles) ? (rawRoles as string[]) : [];
    const revokesSuperAdmin = targetRoles.includes("super_admin") && !grantsSuperAdmin;

    if (grantsSuperAdmin || revokesSuperAdmin) {
      const { adminRoles: callerRoles, isDeveloper } = await requireAdminProfileWithRoles(supabase, userId);
      if (!isSuperAdmin(callerRoles, isDeveloper)) {
        return {
          error: grantsSuperAdmin
            ? "Only super admins can assign the super_admin role"
            : "Only super admins can remove the super_admin role",
        };
      }
    }
  } catch (err) {
    logError(err, { action: "updateAdminRoles.privilegeCheck", extra: { profileId } });
    return { error: "Could not verify permissions for this change. No change was made." };
  }

  const { error } = await supabase.from("profiles").update({ admin_roles: adminRoles }).eq("id", profileId);

  if (error) {
    return { error: error.message };
  }

  invalidate.adminProfiles();
  return { success: true };
}

export async function inviteUser(formData: FormData) {
  if (resolveBackend("members") === "playaos") {
    try {
      const { domains, member } = await adminApiContext();
      const email = String(formData.get("email") ?? "");
      await domains.members.adminOperation({
        action: "invite",
        firstName: String(formData.get("first_name") ?? ""),
        lastName: String(formData.get("last_name") ?? ""),
        email,
        phone: String(formData.get("phone") ?? "") || null,
        role: adminMemberRoleInput.parse(formData.get("role") ?? "member"),
        status: adminMemberStatusInput.parse(formData.get("status") ?? "active"),
        virginBurner: formData.get("virgin_burner") === "on",
        sendInvite: formData.get("send_invite") === "on",
      });
      invalidate.adminProfiles();
      track(member.id, EVENTS.USER_INVITED, { email });
      return { success: true };
    } catch (error) {
      return { error: error instanceof Error ? error.message : "Could not invite member" };
    }
  }
  const caller = await adminCallerOrError();
  if ("error" in caller) return { error: caller.error };
  const { userId, supabase } = caller;

  const firstName = formData.get("first_name") as string;
  const lastName = formData.get("last_name") as string;
  const email = formData.get("email") as string;
  const phone = formData.get("phone") as string;
  const role = formData.get("role") as string;
  const status = formData.get("status") as string;

  const virginBurner = formData.get("virgin_burner") === "on";
  const sendInvite = formData.get("send_invite") === "on";

  const userData = {
    name: `${firstName} ${lastName}`.trim(),
    phone: phone || null,
  };

  // inviteUserByEmail sends an email; createUser does not
  const { data: newUser, error: createError } = sendInvite
    ? await supabase.auth.admin.inviteUserByEmail(email, { data: userData })
    : await supabase.auth.admin.createUser({
        email,
        email_confirm: true,
        user_metadata: userData,
      });

  if (createError) {
    if (createError.message.includes("already been registered")) {
      return { error: "A user with this email already exists" };
    }
    return { error: createError.message };
  }

  // Update the profile that was auto-created by the trigger
  if (newUser.user) {
    const { error: updateError } = await supabase
      .from("profiles")
      .update({
        first_name: firstName,
        last_name: lastName,
        phone: phone || null,
        role,
        status,
        burning_man_before: !virginBurner,
      } as never)
      .eq("id", newUser.user.id);

    if (updateError) {
      logError(updateError, { action: "inviteUser.updateProfile" });
    }
  }

  invalidate.adminProfiles();
  track(userId, EVENTS.USER_INVITED, { email });
  return { success: true };
}

// Alias for backward compatibility
export const createMember = inviteUser;

export async function updateProfileFull(profileId: string, data: ProfileFormData) {
  return withErrorHandling(
    async () => {
      if (resolveBackend("members") === "playaos") {
        const { domains, member } = await adminApiContext();
        const patch = toApiProfilePatch(data, await domains.members.getSelfProfileYear());
        if (patch.campYear) delete patch.campYear.attendanceResponse;
        await domains.members.adminOperation({ action: "profile", profileId, ...patch });
        invalidate.adminProfiles();
        invalidate.memberProfile();
        track(member.id, EVENTS.PROFILE_UPDATED_ADMIN, { profileId });
        return;
      }

      const { userId, supabase } = await requireAdminCaller();

      // Fetch current profile for diff computation
      const { data: before } = await queryProfileById(supabase, profileId, PROFILE_FIELDS.full);

      // Shared helpers with member profile path — prevents camp-year field drift.
      const updates = buildProfileUpdatePayload(data);
      const currentYear = new Date().getFullYear();
      const campYearFields = { ...buildCampYearPayload(data) };
      // Attendance stays on the dedicated admin control (`updateAttendanceResponse`).
      delete campYearFields.attendance_response;

      const result = await supabase
        .from("profiles")
        .update(updates as never)
        .eq("id", profileId);

      unwrapMutation(result);

      // Upsert year-scoped fields to member_camp_years
      await upsertCampYear(supabase, profileId, currentYear, campYearFields);

      // Compute diff and insert audit log
      if (before) {
        const changes: Record<string, { from: unknown; to: unknown }> = {};
        for (const [key, newVal] of Object.entries(updates)) {
          const oldVal = (before as Record<string, unknown>)[key];
          if (JSON.stringify(oldVal) !== JSON.stringify(newVal)) {
            changes[key] = { from: oldVal, to: newVal };
          }
        }
        if (Object.keys(changes).length > 0) {
          await supabase.from("profile_edit_logs").insert({
            profile_id: profileId,
            editor_user_id: userId,
            changes: changes as Record<string, Json>,
          });
        }
      }

      logInfo(`Admin ${userId} updated profile ${profileId}`, {
        action: "updateProfileFull",
        extra: { adminId: userId, profileId },
      });

      invalidate.adminProfiles();
      invalidate.memberProfile();
      track(userId, EVENTS.PROFILE_UPDATED_ADMIN, { profileId });
    },
    { action: "updateProfileFull" },
  );
}

export async function adminUploadMemberPhoto(profileId: string, formData: FormData): Promise<Result<{ url: string }>> {
  return withErrorHandling(
    async () => {
      const domains = await requirePlayaosAdmin();
      const member = await domains.session.getCurrentMember();
      if (!member) throw new AuthError();
      const result = await domains.photos.upload(formData, profileId, true);
      invalidate.adminProfiles();
      invalidate.memberProfile();
      track(member.id, EVENTS.PROFILE_PHOTO_UPLOADED, { profileId, admin: true });
      return result;
    },
    { action: "adminUploadMemberPhoto" },
  );
}

const bikeInterestSchema = z
  .object({
    wants_bike_rental: z.boolean(),
    bike_type_preference: z.enum(BIKE_TYPES).optional(),
  })
  .refine((d) => !(d.wants_bike_rental === true && !d.bike_type_preference), {
    message: "Pick ebike or pedal when you want a bike rental",
    path: ["bike_type_preference"],
  })
  .refine((d) => !(d.wants_bike_rental === false && d.bike_type_preference), {
    message: "Clear the bike type when you don't want a bike rental",
    path: ["bike_type_preference"],
  });

export type AdminBikeInterestInput = z.infer<typeof bikeInterestSchema>;

export async function adminSetBikeInterest(
  profileId: string,
  input: AdminBikeInterestInput,
): Promise<Result<{ year: number }>> {
  return withErrorHandling(
    async () => {
      if (resolveBackend("members") === "playaos") {
        const domains = await requirePlayaosAdmin();
        const parsed = bikeInterestSchema.safeParse(input);
        if (!parsed.success) throw new ActionError(parsed.error.errors[0]?.message ?? "Invalid input", "VALIDATION");
        const year = await domains.members.getSelfProfileYear();
        await domains.members.adminOperation({
          action: "bike_interest",
          profileId,
          year,
          wantsBikeRental: parsed.data.wants_bike_rental,
          bikeTypePreference: parsed.data.wants_bike_rental ? (parsed.data.bike_type_preference ?? null) : null,
        });
        invalidate.bikeInterest();
        invalidate.memberProfile();
        invalidate.adminProfiles();
        return { year };
      }

      const { supabase } = await requireAdminCaller();
      const parsed = bikeInterestSchema.safeParse(input);
      if (!parsed.success) {
        throw new ActionError(parsed.error.errors[0]?.message ?? "Invalid input", "VALIDATION");
      }

      const year = new Date().getFullYear();
      const { error } = await upsertCampYear(supabase, profileId, year, {
        wants_bike_rental: parsed.data.wants_bike_rental,
        bike_type_preference: parsed.data.wants_bike_rental ? (parsed.data.bike_type_preference ?? null) : null,
      });
      if (error) {
        throw new ActionError("Couldn't save bike preference", "DATABASE");
      }

      invalidate.bikeInterest();
      invalidate.memberProfile();
      invalidate.adminProfiles();
      return { year };
    },
    { action: "adminSetBikeInterest" },
  );
}

export async function adminSubmitSummerCampRsvp(
  profileId: string,
  eventId: string,
  payload: {
    nights_attending: string[];
    is_day_trip_only?: boolean;
    dietary_restrictions?: string | null;
    notes?: string | null;
  },
): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      if (resolveBackend("members") === "playaos") {
        await (await requirePlayaosAdmin()).members.adminOperation({
          action: "summer_rsvp",
          profileId,
          eventId,
          nightsAttending: payload.nights_attending,
          isDayTripOnly: payload.is_day_trip_only ?? false,
          dietaryRestrictions: payload.dietary_restrictions || null,
          notes: payload.notes || null,
        });
        invalidate.memberSummerCamp();
        identifyFromDb(profileId);
        track(profileId, EVENTS.SUMMER_CAMP_RSVP_SUBMITTED, { eventId, admin: true });
        return;
      }

      const { supabase } = await requireAdminCaller();

      const data = {
        user_id: profileId,
        event_id: eventId,
        status: "confirmed",
        nights_attending: payload.nights_attending,
        is_day_trip_only: payload.is_day_trip_only ?? false,
        dietary_restrictions: payload.dietary_restrictions || null,
        notes: payload.notes || null,
        owes_food: true,
        updated_at: new Date().toISOString(),
      };

      const { data: existing } = await supabase
        .from("summer_camp_rsvps")
        .select("id")
        .eq("user_id", profileId)
        .eq("event_id", eventId)
        .maybeSingle();

      if (existing) {
        unwrapMutation(
          await supabase
            .from("summer_camp_rsvps")
            .update(data as never)
            .eq("id", existing.id),
        );
      } else {
        unwrapMutation(await supabase.from("summer_camp_rsvps").insert(data as never));
      }

      invalidate.memberSummerCamp();
      identifyFromDb(profileId);
      track(profileId, EVENTS.SUMMER_CAMP_RSVP_SUBMITTED, { eventId, admin: true });
    },
    { action: "adminSubmitSummerCampRsvp" },
  );
}

export async function adminCancelSummerCampRsvp(rsvpId: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      if (resolveBackend("members") === "playaos") {
        const result = await (await requirePlayaosAdmin()).members.adminOperation({ action: "summer_cancel", rsvpId });
        invalidate.memberSummerCamp();
        if (result.profileId) identifyFromDb(result.profileId);
        return;
      }

      const { supabase } = await requireAdminCaller();

      const { data: rsvp } = await supabase.from("summer_camp_rsvps").select("user_id").eq("id", rsvpId).single();
      if (!rsvp) {
        throw new NotFoundError("RSVP");
      }

      unwrapMutation(
        await supabase
          .from("summer_camp_rsvps")
          .update({ status: "cancelled", updated_at: new Date().toISOString() })
          .eq("id", rsvpId),
      );

      invalidate.memberSummerCamp();
      identifyFromDb(rsvp.user_id);
    },
    { action: "adminCancelSummerCampRsvp" },
  );
}

export async function adminRsvpToMeeting(
  profileId: string,
  meetingId: string,
  dateOptionId: string,
): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      if (resolveBackend("members") === "playaos") {
        await (await requirePlayaosAdmin()).members.adminOperation({
          action: "meeting_rsvp",
          profileId,
          meetingId,
          dateOptionId,
        });
        invalidate.memberMeetings();
        invalidate.adminMeetings();
        track(profileId, EVENTS.MEETING_RSVP_CREATED, { meetingId, dateOptionId, admin: true });
        return;
      }

      const { supabase } = await requireAdminCaller();

      unwrapMutation(
        await supabase.from("meeting_rsvps").upsert(
          {
            user_id: profileId,
            meeting_id: meetingId,
            date_option_id: dateOptionId,
          },
          { onConflict: "meeting_id,user_id" },
        ),
      );

      invalidate.memberMeetings();
      invalidate.adminMeetings();
      track(profileId, EVENTS.MEETING_RSVP_CREATED, { meetingId, dateOptionId, admin: true });
    },
    { action: "adminRsvpToMeeting" },
  );
}

export async function adminCancelMeetingRsvp(profileId: string, meetingId: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      if (resolveBackend("members") === "playaos") {
        await (await requirePlayaosAdmin()).members.adminOperation({ action: "meeting_cancel", profileId, meetingId });
        invalidate.memberMeetings();
        invalidate.adminMeetings();
        track(profileId, EVENTS.MEETING_RSVP_CANCELLED, { meetingId, admin: true });
        return;
      }

      const { supabase } = await requireAdminCaller();
      unwrapMutation(
        await supabase.from("meeting_rsvps").delete().eq("user_id", profileId).eq("meeting_id", meetingId),
      );
      invalidate.memberMeetings();
      invalidate.adminMeetings();
      track(profileId, EVENTS.MEETING_RSVP_CANCELLED, { meetingId, admin: true });
    },
    { action: "adminCancelMeetingRsvp" },
  );
}

export async function getProfileEditHistory(profileId: string) {
  if (resolveBackend("members") === "playaos") {
    try {
      return (await (await requirePlayaosAdmin()).members.adminHistory(profileId)).data.map((row) => ({
        ...row,
        editorName: row.editorName ?? "Unknown",
      }));
    } catch (error) {
      logError(error, { action: "getProfileEditHistory" });
      throw error;
    }
  }
  const caller = await adminCallerOrError();
  if ("error" in caller) return [];
  const { supabase } = caller;

  const { data, error } = await supabase
    .from("profile_edit_logs")
    .select("id, editor_user_id, changes, created_at")
    .eq("profile_id", profileId)
    .order("created_at", { ascending: false })
    .limit(20);

  if (error || !data) {
    if (error) {
      logError(error, { action: "getProfileEditHistory" });
      throw error;
    }
    return [];
  }

  // Resolve editor names
  if (data.length === 0) return [];

  const editorIds = [...new Set(data.map((d) => d.editor_user_id))];
  const { data: editors } = await supabase.from("profiles").select("id, name").in("id", editorIds);

  const editorMap = new Map((editors ?? []).map((e) => [e.id, e.name ?? "Unknown"]));

  return data.map((log) => ({
    id: log.id,
    editorName: editorMap.get(log.editor_user_id) ?? "Unknown",
    changes: log.changes as Record<string, { from: unknown; to: unknown }>,
    createdAt: log.created_at,
  }));
}

export async function getProfileById(profileId: string, year?: number) {
  if (resolveBackend("members") === "playaos") {
    try {
      const domains = await requirePlayaosAdmin();
      const activeYear = year ?? (await domains.members.getSelfProfileYear());
      return await domains.members.adminDetail(profileId, activeYear);
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 404) return null;
      logError(error, { action: "getProfileById" });
      throw error;
    }
  }
  const caller = await adminCallerOrError();
  if ("error" in caller) return null;
  const { supabase } = caller;

  const { data: profile, error } = await queryProfileById(supabase, profileId, PROFILE_FIELDS.full);

  if (error) {
    logError(error, { action: "getProfileById" });
    return null;
  }

  return profile;
}

export async function deleteProfile(profileId: string) {
  if (resolveBackend("members") === "playaos") {
    try {
      const { domains, member } = await adminApiContext();
      await domains.members.adminOperation({ action: "delete", profileId });
      invalidate.adminProfiles();
      identifyFromDb(profileId);
      track(member.id, EVENTS.PROFILE_DELETED, { profileId });
      return { success: true };
    } catch (error) {
      return { error: error instanceof Error ? error.message : "Member update failed" };
    }
  }
  const caller = await adminCallerOrError();
  if ("error" in caller) return { error: caller.error };
  const { userId, supabase } = caller;

  // Clean up NO ACTION FK references before deleting auth user
  await cleanupProfileForeignKeys(supabase, [profileId], "deleteProfile");

  // Delete the auth user (this will cascade delete the profile)
  const { error } = await supabase.auth.admin.deleteUser(profileId);

  if (error) {
    return { error: error.message };
  }

  // Resend contacts removed — no contact sync needed

  invalidate.adminProfiles();
  track(userId, EVENTS.PROFILE_DELETED, { profileId });
  return { success: true };
}

// Alias for backward compatibility
export const deleteMember = deleteProfile;
