"use server";

import { dbAdmin } from "@playa-os/db/client";
import { escapeLikePattern, memberNameSearch } from "@playa-os/db/queries";
import { profileEditLogs, profiles } from "@playa-os/db/schema";
import type { EventAccessActor } from "@playa-os/portal-auth";
import { requireAdminContext, requireFullAdminContext } from "@playa-os/portal-auth/context";
import { normalizeAdminRoles } from "@playa-os/portal-auth/roles";
import { EVENTS, identifyFromDb, track } from "@playa-os/portal-data/analytics";
import {
  assertValidProfileStatus,
  assertValidProfileTransition,
  isAdminRole,
  isValidProfileRole,
  PROFILE_ROLES,
  type ProfileStatus,
} from "@playa-os/portal-data/contracts";
import { isValidAttendanceResponse } from "@playa-os/portal-data/contracts/attendance";
import {
  checkPlanLimit,
  runWithOrgLock,
  statusCountsAgainstAdminCap,
  statusCountsAgainstMemberCap,
} from "@playa-os/portal-data/gates/plan-limits";
import { writeAdminFullProfile } from "@playa-os/portal-data/members/admin-full-profile-write";
import { deleteOrgProfile } from "@playa-os/portal-data/members/delete-profile";
import { writeParticipation } from "@playa-os/portal-data/participation/write";
import { getYearsAttended } from "@playa-os/portal-data/queries/camp-years";
import { invalidate } from "@playa-os/portal-infra/cache";
import {
  adminReadOrFallback,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@playa-os/portal-infra/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { logError, logInfo } from "@playa-os/portal-infra/errors/logger";
import { buildSupabaseUserMetadata, isDuplicateSupabaseUserError } from "@playa-os/portal-infra/supabase/admin";
import { createServiceClient } from "@playa-os/portal-infra/supabase/server";
import { and, count, desc, eq, ilike, inArray, or, type SQL, sql } from "drizzle-orm";

import { type ProfileFormData, profileDatesSchema } from "@/app/member/profile/profile-schema";
import { mergeProfileWithCampYear } from "@/app/member/profile/profile-transforms";
import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { participationScopeOf } from "@/lib/participation-scope";
import { resolveRenderedEventScope } from "@/lib/request-event-scope";
import { readScopeParticipation } from "@/lib/scope-participation";
import { writeRenderedScopeFields } from "@/lib/write-rendered-scope";

import { sendInviteToMember } from "./import-actions";

type Json = string | number | boolean | null | { [key: string]: Json } | Json[];

/** True when the caller may grant or revoke admin-conferring profile roles. */
function callerMayMutateAdminRoles(ctx: { role: string | null }): boolean {
  return ctx.role === "super_admin";
}

/**
 * Assert super-admin when the change grants or removes admin-conferring access.
 * Fail closed if the target cannot be read (PLA-1057 / waffles-admin #579).
 */
async function assertMayChangeAdminPrivilege(opts: {
  orgId: string;
  profileId: string;
  nextRole: string;
  caller: { role: string | null };
}): Promise<void> {
  const escalating = isAdminRole(opts.nextRole);
  const target = await dbAdmin.query.profiles.findFirst({
    where: and(eq(profiles.id, opts.profileId), eq(profiles.orgId, opts.orgId)),
    columns: { role: true, isDeveloper: true },
  });
  if (!target) throw new NotFoundError("Profile", opts.profileId);

  const demoting = !escalating && (isAdminRole(target.role) || target.isDeveloper === true);
  if (!(escalating || demoting)) return;

  if (!callerMayMutateAdminRoles(opts.caller)) {
    throw new ForbiddenError(
      escalating ? "Only super admins can grant an admin role" : "Only super admins can remove another admin's access",
    );
  }
}

async function createSupabaseUser(email: string, firstName: string, lastName: string) {
  const supabase = createServiceClient();
  const { data, error } = await supabase.auth.admin.createUser({
    email,
    email_confirm: true,
    user_metadata: buildSupabaseUserMetadata(firstName, lastName),
  });

  if (error) {
    if (isDuplicateSupabaseUserError(error)) throw new ConflictError("A user with this email already exists");
    throw new Error(error.message || "Failed to create user");
  }

  if (!data.user?.id) throw new Error("Failed to create user");
  return data.user.id;
}

async function deleteSupabaseUser(supabaseUserId: string) {
  const supabase = createServiceClient();
  const { error } = await supabase.auth.admin.deleteUser(supabaseUserId);
  if (error) {
    const message = error.message?.toLowerCase() ?? "";
    if (message.includes("not found") || message.includes("does not exist")) return;
    throw new Error(error.message || "Failed to delete user");
  }
}

export async function getProfiles(filters?: {
  role?: string;
  status?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}) {
  const { orgId } = await requireAdminContext();
  const page = filters?.page ?? 0;
  const pageSize = filters?.pageSize ?? 20;
  const offset = page * pageSize;

  try {
    const conditions: SQL[] = [eq(profiles.orgId, orgId)];

    if (!filters?.role || filters.role === "all") {
      conditions.push(inArray(profiles.role, ["super_admin", "admin", "member"]));
    } else {
      conditions.push(eq(profiles.role, filters.role));
    }

    if (!filters?.status || filters.status === "all") {
      conditions.push(inArray(profiles.status, ["active", "approved", "inactive", "rejected"]));
    } else if (filters.status === "active") {
      // "approved" is a legacy status that maps to active in the UI — include both
      conditions.push(inArray(profiles.status, ["active", "approved"]));
    } else {
      conditions.push(eq(profiles.status, filters.status));
    }

    const search = filters?.search?.trim();
    if (search) {
      const searchCondition = or(
        memberNameSearch(profiles.name, search),
        ilike(profiles.email, `%${escapeLikePattern(search)}%`),
      );
      if (searchCondition) conditions.push(searchCondition);
    }

    const where = and(...conditions);

    const [data, totalResult] = await Promise.all([
      dbAdmin.query.profiles.findMany({
        where,
        columns: {
          id: true,
          name: true,
          email: true,
          phone: true,
          role: true,
          status: true,
          adminRoles: true,
          invitedAt: true,
          createdAt: true,
        },
        orderBy: [desc(profiles.createdAt)],
        limit: pageSize,
        offset,
      }),
      dbAdmin.select({ count: count() }).from(profiles).where(where),
    ]);

    return { data: data ?? [], total: totalResult[0]?.count ?? 0 };
  } catch (error) {
    logError(error, { action: "getProfiles" });
    return { data: [], total: 0 };
  }
}

// Keep the old function name as an alias for backward compatibility
export const getMembers = getProfiles;

export async function updateProfileRole(profileId: string, role: string) {
  return withErrorHandling(
    async () => {
      const ctx = await requireFullAdminContext();
      const { orgId, userId } = ctx;

      if (!isValidProfileRole(role)) {
        throw new ValidationError(`Invalid role. Must be one of: ${PROFILE_ROLES.join(", ")}`);
      }

      // Super admin required to grant or revoke admin-conferring roles (PLA-1057).
      await assertMayChangeAdminPrivilege({
        orgId,
        profileId,
        nextRole: role,
        caller: ctx,
      });

      if (isAdminRole(role)) {
        // Lock the org row + re-read the profile inside the lock to prevent
        // TOCTOU — isAdminPromotion must be computed from fresh data so a
        // concurrent demotion between a pre-lock read and the write can't skip
        // a now-required cap check.
        await runWithOrgLock(orgId, async (tx) => {
          const fresh = await tx.query.profiles.findFirst({
            where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
            columns: { role: true, status: true },
          });
          if (!fresh) throw new NotFoundError("Profile", profileId);
          // Gate only on actual promotions that consume a slot: admin ↔ super_admin
          // swaps don't change the count. Also skip when the profile's status
          // wouldn't count against the cap (pending promotions don't consume slots).
          if (!isAdminRole(fresh.role) && statusCountsAgainstAdminCap(fresh.status ?? "")) {
            await checkPlanLimit(orgId, "admins", tx);
          }
          await tx
            .update(profiles)
            .set({ role })
            .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));
        });
      } else {
        await dbAdmin
          .update(profiles)
          .set({ role })
          .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));
      }

      invalidate.adminProfiles();
      identifyFromDb(profileId);
      track(userId, EVENTS.PROFILE_ROLE_UPDATED, { profileId, role });
    },
    { action: "updateProfileRole" },
  );
}

// Alias for backward compatibility
export const updateMemberRole = updateProfileRole;

export async function updateProfileStatus(profileId: string, status: string) {
  return withErrorHandling(
    async () => {
      const { orgId, userId } = await requireFullAdminContext();

      assertValidProfileStatus(status);

      if (statusCountsAgainstMemberCap(status)) {
        // Target status consumes the member cap — lock org + re-read the
        // profile inside the lock to prevent TOCTOU on the wasCount check.
        await runWithOrgLock(orgId, async (tx) => {
          const fresh = await tx.query.profiles.findFirst({
            where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
            columns: { status: true, role: true },
          });
          if (!fresh) throw new NotFoundError("Profile", profileId);
          assertValidProfileTransition(fresh.status as ProfileStatus, status);
          // Gate only on transitions where the count goes UP — skip if the
          // source status already counts (approved → active stays flat).
          if (!statusCountsAgainstMemberCap(fresh.status ?? "")) {
            await checkPlanLimit(orgId, "members", tx);
          }
          // Also gate admin cap when an admin-role profile enters a counted
          // status — mirrors countUsage("admins") which filters by both role
          // and status so only this path can bypass it.
          if (isAdminRole(fresh.role) && !statusCountsAgainstAdminCap(fresh.status ?? "")) {
            await checkPlanLimit(orgId, "admins", tx);
          }
          await tx
            .update(profiles)
            .set({ status })
            .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));
        });
      } else {
        // Target status doesn't consume the cap — no lock needed.
        const profile = await dbAdmin.query.profiles.findFirst({
          where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
          columns: { status: true },
        });
        if (!profile) throw new NotFoundError("Profile", profileId);
        assertValidProfileTransition(profile.status as ProfileStatus, status);
        await dbAdmin
          .update(profiles)
          .set({ status })
          .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));
      }

      invalidate.adminProfiles();
      identifyFromDb(profileId);
      track(userId, EVENTS.PROFILE_STATUS_UPDATED, { profileId, status });
    },
    { action: "updateProfileStatus" },
  );
}

// Alias for backward compatibility
export const updateMemberStatus = updateProfileStatus;

export async function updateProfile(
  profileId: string,
  data: { first_name?: string; last_name?: string; phone?: string | null },
) {
  return withErrorHandling(
    async () => {
      const { orgId, userId } = await requireFullAdminContext();

      const updates: Record<string, unknown> = {};
      if (data.first_name !== undefined) updates.firstName = data.first_name;
      if (data.last_name !== undefined) updates.lastName = data.last_name;
      if (data.phone !== undefined) updates.phone = data.phone;

      if (Object.keys(updates).length === 0) return;

      await dbAdmin
        .update(profiles)
        .set(updates)
        .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));

      invalidate.adminProfiles();
      identifyFromDb(profileId);
      track(userId, EVENTS.PROFILE_UPDATED_ADMIN, { profileId });
    },
    { action: "updateProfile" },
  );
}

export async function updateAdminRoles(profileId: string, adminRoles: string[]) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireFullAdminContext();

      // Drop unknown sub-roles before persisting — adminRoles gates sensitive admin
      // nav/features, so only the known set (finance/operations/membership/scholarship)
      // may be written. Unrecognized strings are silently filtered out.
      const validAdminRoles = normalizeAdminRoles(adminRoles);

      await dbAdmin
        .update(profiles)
        .set({ adminRoles: validAdminRoles })
        .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));

      invalidate.adminProfiles();
    },
    { action: "updateAdminRoles" },
  );
}

/**
 * Writes bike interest for the scope the member panel rendered (ADR-132). `scopeToken` is that
 * scope (`eventScopeToken`), re-authorized here, never re-read from the event cookie.
 *
 * - Event: writes that event's camp details only (an archived event is refused; a member with no
 *   participation there is NotFound). On the year's main event the shared writer also writes the
 *   annual row.
 * - Annual: writes the rendered year's `member_camp_years` row and mirrors it onto the year's
 *   main event in one transaction, under the same profile / member-year / annual-row locks the
 *   former annual-only writer took (`writeParticipation` year scope).
 */
export async function setBikeInterest(
  scopeToken: unknown,
  profileId: string,
  wantsBikeRental: boolean,
  bikeTypePreference: "ebike" | "pedal" | null,
) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId: actorProfileId, role } = await requireAdminContext();
      // gate: requireAdminContext() above admitted the caller, delegates included: that is the gate result.
      // A declined bike rental can't carry a type preference — normalize server-side so this
      // holds regardless of what a direct caller sends.
      await writeRenderedScopeFields(
        delegatedScopeActor({ orgId, profileId: actorProfileId, role }, true),
        scopeToken,
        profileId,
        {
          wantsBikeRental,
          bikeTypePreference: wantsBikeRental ? bikeTypePreference : null,
        },
      );

      invalidate.adminMemberDetail(profileId);
    },
    { action: "setBikeInterest" },
  );
}

/**
 * Invite a member. An attendance choice is recorded for the annual year the page rendered
 * (ADR-132, playa-0i3qp.11.2.20), never the clock. On an event the page offers no attendance
 * choice and one is refused before anything is created: putting an invited member into an event
 * is participation lifecycle work (playa-0i3qp.11.5.3).
 */
export async function inviteUser(scopeToken: unknown, formData: FormData) {
  return withErrorHandling(
    async () => {
      const ctx = await requireFullAdminContext();
      const { orgId, userId } = ctx;

      const firstName = formData.get("first_name") as string;
      const lastName = formData.get("last_name") as string;
      const email = formData.get("email") as string;
      const phone = formData.get("phone") as string;
      const role = formData.get("role") as string;
      const status = formData.get("status") as string;
      const virginBurner = formData.get("virgin_burner") === "on";
      const sendInvite = formData.get("send_invite") === "on";
      const attendingRaw = formData.get("attending") as string | null;
      const attending = attendingRaw && isValidAttendanceResponse(attendingRaw) ? attendingRaw : null;

      if (isAdminRole(role) && !callerMayMutateAdminRoles(ctx)) {
        throw new ForbiddenError("Only super admins can grant an admin role");
      }

      const attendanceYear = attending ? await annualAttendanceYear(ctx, scopeToken) : null;

      // Gate before any external auth writes — fail-closed if the org is at
      // its plan caps. Only approved/active inviteUser calls consume a slot;
      // both predicates mirror countUsage so the gates can never drift.
      if (statusCountsAgainstMemberCap(status)) {
        await checkPlanLimit(orgId, "members");
      }
      if (isAdminRole(role) && statusCountsAgainstAdminCap(status)) {
        await checkPlanLimit(orgId, "admins");
      }

      const supabaseUserId = await createSupabaseUser(email, firstName, lastName);

      const profileId = crypto.randomUUID();
      try {
        const [inserted] = await dbAdmin
          .insert(profiles)
          .values({
            id: profileId,
            supabaseUserId,
            email,
            firstName,
            lastName,
            phone: phone || null,
            role,
            status,
            burningManBefore: !virginBurner,
            orgId,
            referralCode: crypto.randomUUID().slice(0, 8),
          })
          .onConflictDoNothing()
          .returning({ id: profiles.id });
        if (!inserted) throw new ConflictError("A profile with this email or referral code already exists");
      } catch (dbError) {
        try {
          await deleteSupabaseUser(supabaseUserId);
        } catch {
          // Compensation failed — log but don't swallow original error
        }
        throw dbError;
      }

      if (attending && attendanceYear !== null) {
        try {
          // Through the shared writer (playa-0i3qp.11.5.9): it takes the member-year lock and
          // mirrors the answer onto the year's main event, creating the participation the way
          // admin provisioning does.
          await dbAdmin.transaction((tx) =>
            writeParticipation(
              tx,
              { orgId, profileId, scope: { year: attendanceYear } },
              { attendanceResponse: attending },
              { create: "approved" },
            ),
          );
        } catch (campYearError) {
          // Member was already created — don't fail the action over a non-critical attendance write
          logError(campYearError, { action: "inviteUser:writeParticipation", extra: { profileId, orgId } });
        }
      }

      if (sendInvite) {
        try {
          const inviteResult = await sendInviteToMember(profileId);
          if (!inviteResult.success) {
            logError(new Error(inviteResult.error ?? "sendInviteToMember failed"), {
              action: "inviteUser:sendInvite",
              extra: { profileId, orgId },
            });
          }
        } catch (inviteError) {
          logError(inviteError, { action: "inviteUser:sendInvite", extra: { profileId, orgId } });
        }
      }

      invalidate.adminProfiles();
      track(userId, EVENTS.USER_INVITED, { email });
    },
    { action: "inviteUser" },
  );
}

// Alias for backward compatibility
export const createMember = inviteUser;

/** The annual year an invite's attendance is recorded for; an event scope is refused. */
async function annualAttendanceYear(actor: EventAccessActor, scopeToken: unknown): Promise<number> {
  // The caller passed requireFullAdminContext(): that is the gate result.
  const scope = await resolveRenderedEventScope(delegatedScopeActor(actor, true), scopeToken, "manage");
  if (scope.kind !== "annual") {
    throw new ValidationError("Attendance for an event is set when the member joins that event");
  }
  return scope.year;
}

export async function updateProfileFull(scopeToken: unknown, profileId: string, data: ProfileFormData) {
  return withErrorHandling(
    async () => {
      const { orgId, userId, profileId: actorProfileId, role } = await requireFullAdminContext();
      // gate: requireFullAdminContext() above admitted the caller: that is the gate result.

      // The client sends these dates; parse them as the member's own save does, so a crafted date
      // or an inverted pair is refused before anything is written (playa-0i3qp.11.2.36).
      const dates = profileDatesSchema.safeParse(data);
      if (!dates.success) throw new ValidationError(dates.error.issues[0]?.message ?? "Invalid date");

      // The scope the page rendered, re-authorized: never the event cookie, which another tab may
      // have switched since render (ADR-132, playa-0i3qp.11.2.20).
      const scope = await resolveRenderedEventScope(
        delegatedScopeActor({ orgId, profileId: actorProfileId, role }, true),
        scopeToken,
        "manage",
      );

      // Fetch current profile for diff computation
      const before = await dbAdmin.query.profiles.findFirst({
        where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
      });

      // Split into profile fields and year-scoped camp year fields
      const updates = {
        firstName: data.first_name,
        lastName: data.last_name,
        phone: data.phone || null,
        playaName: data.playa_name || null,
        emergencyContactName: data.emergency_contact_name || null,
        emergencyContactRelationship: data.emergency_contact_relationship || null,
        emergencyContactPhone: data.emergency_contact_phone || null,
        birthday: data.birthday || null,
        dietaryRestrictions: data.dietary_restrictions || [],
        otherAllergies: data.other_allergies || null,
        hasEpipen: data.has_epipen || false,
        tshirtSize: data.tshirt_size || null,
        bio: data.bio || null,
        referredByUserId: data.referred_by_user_id || null,
        socialMedia: data.social_media || null,
        showSocialsInDirectory: data.show_socials_in_directory || false,
        directoryNameDisplay: data.directory_name_display || "name",
        teamInterests: data.team_interests || [],
        homeCity: data.home_city || null,
      };

      // Participation fields go to the rendered scope: event A's participation, or the annual
      // year's member_camp_years row. Neither falls back to the server clock.
      const participationFields = {
        arrivalDate: data.arrival_date || null,
        departureDate: data.departure_date || null,
        arrivalTime: data.arrival_time || null,
        departureTime: data.departure_time || null,
        isBuildWeek: data.is_build_week || false,
        buildArrivalDate: data.build_arrival_date || null,
        isStrike: data.is_strike || false,
        transportMode: data.transport_mode === "unsure" ? null : data.transport_mode || null,
        burnerBusArrivalDate: data.burner_bus_arrival_date || null,
        burnerBusArrivalTime: data.burner_bus_arrival_time || null,
        burnerAirArrivalDate: data.burner_air_arrival_date || null,
        burnerAirArrivalTime: data.burner_air_arrival_time || null,
        burnerAirDepartureDate: data.burner_air_departure_date || null,
        burnerAirDepartureTime: data.burner_air_departure_time || null,
        privatePlaneArrivalDate: data.private_plane_arrival_date || null,
        privatePlaneArrivalTime: data.private_plane_arrival_time || null,
        privatePlaneDepartureDate: data.private_plane_departure_date || null,
        privatePlaneDepartureTime: data.private_plane_departure_time || null,
        containerService: data.container_service || null,
        containerItemCount: data.container_item_count || 0,
        containerShippingNotes: data.container_shipping_notes || null,
        wantsBikeRental: data.wants_bike_rental || false,
        bikeTypePreference: data.bike_type_preference || null,
        cookOrCleanPreference: data.cook_or_clean_preference || null,
      };

      // Atomic across the profile and the participation. These are one logical edit; without the
      // transaction a failure after the first write leaves half the admin's edit persisted while
      // the action reports an error. Same fix as the leader path in updateGroupMemberProfile
      // (PR #1597) — this path has the identical shape and was what that one was modelled on.
      await writeAdminFullProfile({
        orgId,
        profileId,
        scope: participationScopeOf(scope),
        profile: updates,
        participation: participationFields,
      });

      // Compute diff and insert audit log. Each descriptor pairs the audit-log
      // (snake_case) key with the drizzle (camelCase) field it reads from on both
      // `updates` and `before`, so the two never drift out of sync.
      if (before) {
        const changes: Record<string, { from: unknown; to: unknown }> = {};
        const AUDITED_FIELDS: Array<[snakeKey: string, camelKey: keyof typeof updates]> = [
          ["first_name", "firstName"],
          ["last_name", "lastName"],
          ["phone", "phone"],
          ["playa_name", "playaName"],
          ["emergency_contact_name", "emergencyContactName"],
          ["emergency_contact_relationship", "emergencyContactRelationship"],
          ["emergency_contact_phone", "emergencyContactPhone"],
          ["birthday", "birthday"],
          ["dietary_restrictions", "dietaryRestrictions"],
          ["other_allergies", "otherAllergies"],
          ["has_epipen", "hasEpipen"],
          ["tshirt_size", "tshirtSize"],
          ["bio", "bio"],
          ["referred_by_user_id", "referredByUserId"],
          ["social_media", "socialMedia"],
          ["show_socials_in_directory", "showSocialsInDirectory"],
          ["directory_name_display", "directoryNameDisplay"],
          ["team_interests", "teamInterests"],
          ["home_city", "homeCity"],
        ];
        const beforeRecord = before as Record<string, unknown>;
        for (const [snakeKey, camelKey] of AUDITED_FIELDS) {
          const newVal = updates[camelKey];
          const oldVal = beforeRecord[camelKey];
          if (JSON.stringify(oldVal) !== JSON.stringify(newVal)) {
            changes[snakeKey] = { from: oldVal, to: newVal };
          }
        }
        if (Object.keys(changes).length > 0) {
          await dbAdmin.insert(profileEditLogs).values({
            profileId,
            editorUserId: userId,
            changes: changes as Record<string, Json>,
            orgId,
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

export async function getProfileEditHistory(profileId: string) {
  return adminReadOrFallback(async () => {
    const { orgId } = await requireAdminContext();

    try {
      const data = await dbAdmin.query.profileEditLogs.findMany({
        where: and(eq(profileEditLogs.profileId, profileId), eq(profileEditLogs.orgId, orgId)),
        columns: {
          id: true,
          editorUserId: true,
          changes: true,
          createdAt: true,
        },
        orderBy: [desc(profileEditLogs.createdAt)],
        limit: 20,
      });

      if (data.length === 0) return [];

      // Resolve editor names
      const editorIds = [...new Set(data.map((d) => d.editorUserId))];
      const editors = await dbAdmin.query.profiles.findMany({
        where: and(sql`${profiles.id} IN ${editorIds}`, eq(profiles.orgId, orgId)),
        columns: { id: true, name: true },
      });

      const editorMap = new Map(editors.map((e) => [e.id, e.name ?? "Unknown"]));

      return data.map((log) => ({
        id: log.id,
        editorName: editorMap.get(log.editorUserId) ?? "Unknown",
        changes: log.changes as Record<string, { from: unknown; to: unknown }>,
        createdAt: log.createdAt,
      }));
    } catch (error) {
      logError(error, { action: "getProfileEditHistory" });
      return [];
    }
  }, []);
}

/**
 * The admin member detail's profile, with the member's participation in the scope the page
 * rendered (ADR-132, playa-0i3qp.11.2.20): event A's participation, or the annual year's
 * member_camp_years row. A null token (the page could not render a scope) reads no participation.
 */
export async function getProfileById(scopeToken: unknown, profileId: string) {
  return adminReadOrFallback(async () => {
    const { orgId, profileId: actorProfileId, role } = await requireAdminContext();
    // gate: requireAdminContext() above admitted the caller, delegates included: that is the gate result.
    const scope =
      scopeToken === null
        ? null
        : await resolveRenderedEventScope(
            delegatedScopeActor({ orgId, profileId: actorProfileId, role }, true),
            scopeToken,
            "manage",
            { access: "read" },
          );

    try {
      const profile = await dbAdmin.query.profiles.findFirst({
        where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
      });
      if (!profile) return null;

      try {
        const [campYear, yearsAttended] = await Promise.all([
          scope ? readScopeParticipation(orgId, scope, profileId) : null,
          getYearsAttended(profileId, orgId),
        ]);
        return mergeProfileWithCampYear(profile, campYear, yearsAttended);
      } catch (campYearError) {
        logError(campYearError, { action: "getProfileById:campYear" });
        return mergeProfileWithCampYear(profile, null, []);
      }
    } catch (error) {
      logError(error, { action: "getProfileById" });
      return null;
    }
  }, null);
}

export async function deleteProfile(profileId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, userId } = await requireFullAdminContext();

      // Fetch auth user and email before deleting
      const profile = await dbAdmin.query.profiles.findFirst({
        where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
        columns: { supabaseUserId: true, email: true },
      });

      // Locks the profile and its referees in id order before its applications (portal-data).
      await deleteOrgProfile(dbAdmin, orgId, profileId);

      if (profile?.supabaseUserId) {
        try {
          await deleteSupabaseUser(profile.supabaseUserId);
        } catch (error) {
          logError(error, {
            action: "deleteProfile.supabaseDelete",
            extra: { profileId, supabaseUserId: profile.supabaseUserId },
          });
        }
      }

      // Fire-and-forget: remove from Resend contact list without delaying the response
      // Capture the address: the `profile?.email` guard narrows here, but the narrowing
      // does not survive into the deferred closure now that `email` is nullable.
      const contactEmail = profile?.email;
      if (contactEmail && process.env.RESEND_API_KEY) {
        const { enqueueResendFireAndForget, getResend } = await import("@playa-os/portal-data/email/resend-client");
        const resend = getResend();
        enqueueResendFireAndForget(() => resend.contacts.remove({ email: contactEmail }));
      }

      invalidate.adminProfiles();
      track(userId, EVENTS.PROFILE_DELETED, { profileId });
    },
    { action: "deleteProfile" },
  );
}

// Alias for backward compatibility
export const deleteMember = deleteProfile;
