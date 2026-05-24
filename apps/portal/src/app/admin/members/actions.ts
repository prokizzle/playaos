"use server";

import { clerkClient } from "@clerk/nextjs/server";
import { db } from "@playa-os/db/client";
import { applications, profileEditLogs, profiles, shiftSignups } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { EVENTS, identifyFromDb, track } from "@playa-os/portal-data/analytics";
import {
  assertValidProfileStatus,
  assertValidProfileTransition,
  type ProfileStatus,
} from "@playa-os/portal-data/contracts";
import {
  checkPlanLimit,
  runWithOrgLock,
  statusCountsAgainstAdminCap,
  statusCountsAgainstMemberCap,
} from "@playa-os/portal-data/gates/plan-limits";
import { upsertCampYear } from "@playa-os/portal-data/queries/camp-years";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ConflictError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { requireAuth } from "@playa-os/portal-infra/errors/helpers";
import { logError, logInfo } from "@playa-os/portal-infra/errors/logger";
import { and, count, desc, eq, ilike, inArray, or, type SQL, sql } from "drizzle-orm";

import type { ProfileFormData } from "@/app/member/profile/actions";

type Json = string | number | boolean | null | { [key: string]: Json } | Json[];
const ASSIGNABLE_MEMBER_ROLES = ["member", "admin", "super_admin"] as const;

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

    if (filters?.search) {
      const searchCondition = or(
        ilike(profiles.name, `%${filters.search}%`),
        ilike(profiles.email, `%${filters.search}%`),
      );
      if (searchCondition) {
        conditions.push(searchCondition);
      }
    }

    const where = and(...conditions);

    const [data, totalResult] = await Promise.all([
      db.query.profiles.findMany({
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
      db.select({ count: count() }).from(profiles).where(where),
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
      const { orgId, userId } = await requireAdminContext();

      if (!ASSIGNABLE_MEMBER_ROLES.includes(role as (typeof ASSIGNABLE_MEMBER_ROLES)[number])) {
        throw new ValidationError(`Invalid role. Must be one of: ${ASSIGNABLE_MEMBER_ROLES.join(", ")}`);
      }

      let clerkUserId: string | null = null;

      if (role === "admin" || role === "super_admin") {
        // Lock the org row + re-read the profile inside the lock to prevent
        // TOCTOU — isAdminPromotion must be computed from fresh data so a
        // concurrent demotion between a pre-lock read and the write can't skip
        // a now-required cap check.
        clerkUserId = await runWithOrgLock(orgId, async (tx) => {
          const fresh = await tx.query.profiles.findFirst({
            where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
            columns: { role: true, status: true, clerkUserId: true },
          });
          if (!fresh) throw new NotFoundError("Profile", profileId);
          // Gate only on actual promotions that consume a slot: admin ↔ super_admin
          // swaps don't change the count. Also skip when the profile's status
          // wouldn't count against the cap (pending promotions don't consume slots).
          if (
            fresh.role !== "admin" &&
            fresh.role !== "super_admin" &&
            statusCountsAgainstAdminCap(fresh.status ?? "")
          ) {
            await checkPlanLimit(orgId, "admins", tx);
          }
          await tx
            .update(profiles)
            .set({ role })
            .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));
          return fresh.clerkUserId;
        });
      } else {
        const profile = await db.query.profiles.findFirst({
          where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
          columns: { clerkUserId: true },
        });
        if (!profile) throw new NotFoundError("Profile", profileId);
        clerkUserId = profile.clerkUserId;
        await db
          .update(profiles)
          .set({ role })
          .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));
      }

      // Sync role to Clerk publicMetadata for middleware auth checks
      if (clerkUserId) {
        try {
          const clerk = await clerkClient();
          const clerkUser = await clerk.users.getUser(clerkUserId);
          await clerk.users.updateUserMetadata(clerkUserId, {
            publicMetadata: { ...clerkUser.publicMetadata, role },
          });
        } catch (error) {
          logError(error, { action: "updateProfileRole.clerkSync", extra: { profileId, role } });
        }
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
      const { orgId, userId } = await requireAdminContext();

      assertValidProfileStatus(status);

      let clerkUserId: string | null = null;

      if (statusCountsAgainstMemberCap(status)) {
        // Target status consumes the member cap — lock org + re-read the
        // profile inside the lock to prevent TOCTOU on the wasCount check.
        clerkUserId = await runWithOrgLock(orgId, async (tx) => {
          const fresh = await tx.query.profiles.findFirst({
            where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
            columns: { status: true, role: true, clerkUserId: true },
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
          if (
            (fresh.role === "admin" || fresh.role === "super_admin") &&
            !statusCountsAgainstAdminCap(fresh.status ?? "")
          ) {
            await checkPlanLimit(orgId, "admins", tx);
          }
          await tx
            .update(profiles)
            .set({ status })
            .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));
          return fresh.clerkUserId;
        });
      } else {
        // Target status doesn't consume the cap — no lock needed.
        const profile = await db.query.profiles.findFirst({
          where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
          columns: { status: true, clerkUserId: true },
        });
        if (!profile) throw new NotFoundError("Profile", profileId);
        assertValidProfileTransition(profile.status as ProfileStatus, status);
        clerkUserId = profile.clerkUserId;
        await db
          .update(profiles)
          .set({ status })
          .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));
      }

      // Sync status to Clerk publicMetadata so middleware can reject deactivated users
      if (clerkUserId) {
        try {
          const clerk = await clerkClient();
          const clerkUser = await clerk.users.getUser(clerkUserId);
          await clerk.users.updateUserMetadata(clerkUserId, {
            publicMetadata: { ...clerkUser.publicMetadata, status },
          });
        } catch (error) {
          logError(error, { action: "updateProfileStatus.clerkSync", extra: { profileId, status } });
        }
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
      const { orgId, userId } = await requireAdminContext();

      const updates: Record<string, unknown> = {};
      if (data.first_name !== undefined) updates.firstName = data.first_name;
      if (data.last_name !== undefined) updates.lastName = data.last_name;
      if (data.phone !== undefined) updates.phone = data.phone;

      if (Object.keys(updates).length === 0) return;

      await db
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
      const { orgId } = await requireAdminContext();

      await db
        .update(profiles)
        .set({ adminRoles })
        .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));

      invalidate.adminProfiles();
    },
    { action: "updateAdminRoles" },
  );
}

export async function inviteUser(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, userId } = await requireAdminContext();

      const firstName = formData.get("first_name") as string;
      const lastName = formData.get("last_name") as string;
      const email = formData.get("email") as string;
      const phone = formData.get("phone") as string;
      const role = formData.get("role") as string;
      const status = formData.get("status") as string;
      const virginBurner = formData.get("virgin_burner") === "on";

      // Gate before any external (Clerk) writes — fail-closed if the org is at
      // its plan caps. Only approved/active inviteUser calls consume a slot;
      // both predicates mirror countUsage so the gates can never drift.
      if (statusCountsAgainstMemberCap(status)) {
        await checkPlanLimit(orgId, "members");
      }
      if ((role === "admin" || role === "super_admin") && statusCountsAgainstAdminCap(status)) {
        await checkPlanLimit(orgId, "admins");
      }

      // Create user in Clerk
      let clerkUserId: string;
      try {
        const clerk = await clerkClient();
        const clerkUser = await clerk.users.createUser({
          emailAddress: [email],
          firstName,
          lastName,
          skipPasswordRequirement: true,
          publicMetadata: { role: role || "applicant", status: status || "registered" },
        });
        clerkUserId = clerkUser.id;
      } catch (err: unknown) {
        const errObj = err as { errors?: { code: string; message: string }[]; message?: string };
        const code = errObj?.errors?.[0]?.code;
        if (code === "form_identifier_exists") {
          throw new ConflictError("A user with this email already exists");
        }
        throw new Error(errObj?.errors?.[0]?.message ?? errObj?.message ?? "Failed to create user");
      }

      // Create profile in DB (Clerk webhook is async; create synchronously here)
      const profileId = crypto.randomUUID();
      try {
        await db
          .insert(profiles)
          .values({
            id: profileId,
            clerkUserId,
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
          .onConflictDoNothing();
      } catch (dbError) {
        try {
          const client = await clerkClient();
          await client.users.deleteUser(clerkUserId);
        } catch {
          // Compensation failed — log but don't swallow original error
        }
        throw dbError;
      }

      invalidate.adminProfiles();
      track(userId, EVENTS.USER_INVITED, { email });
    },
    { action: "inviteUser" },
  );
}

// Alias for backward compatibility
export const createMember = inviteUser;

export async function updateProfileFull(profileId: string, data: ProfileFormData) {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const { orgId } = await requireAdminContext();

      // Fetch current profile for diff computation
      const before = await db.query.profiles.findFirst({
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
        adminTitle: data.admin_title || null,
        bio: data.bio || null,
        referredByUserId: data.referred_by_user_id || null,
        socialMedia: data.social_media || null,
        showSocialsInDirectory: data.show_socials_in_directory || false,
        directoryNameDisplay: data.directory_name_display || "name",
        teamInterests: data.team_interests || [],
        homeCity: data.home_city || null,
      };

      // Year-scoped fields go to member_camp_years
      const currentYear = new Date().getFullYear();
      const campYearFields = {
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

      await db
        .update(profiles)
        .set(updates)
        .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));

      // Upsert year-scoped fields to member_camp_years
      await upsertCampYear(profileId, currentYear, orgId, campYearFields);

      // Compute diff and insert audit log
      if (before) {
        const changes: Record<string, { from: unknown; to: unknown }> = {};
        // Map camelCase updates back to snake_case for diff comparison
        const snakeCaseUpdates: Record<string, unknown> = {
          first_name: updates.firstName,
          last_name: updates.lastName,
          phone: updates.phone,
          playa_name: updates.playaName,
          emergency_contact_name: updates.emergencyContactName,
          emergency_contact_relationship: updates.emergencyContactRelationship,
          emergency_contact_phone: updates.emergencyContactPhone,
          birthday: updates.birthday,
          dietary_restrictions: updates.dietaryRestrictions,
          other_allergies: updates.otherAllergies,
          has_epipen: updates.hasEpipen,
          tshirt_size: updates.tshirtSize,
          admin_title: updates.adminTitle,
          bio: updates.bio,
          referred_by_user_id: updates.referredByUserId,
          social_media: updates.socialMedia,
          show_socials_in_directory: updates.showSocialsInDirectory,
          directory_name_display: updates.directoryNameDisplay,
          team_interests: updates.teamInterests,
          home_city: updates.homeCity,
        };
        // Map camelCase drizzle field names to snake_case for comparison
        const camelToSnake: Record<string, string> = {
          firstName: "first_name",
          lastName: "last_name",
          playaName: "playa_name",
          emergencyContactName: "emergency_contact_name",
          emergencyContactRelationship: "emergency_contact_relationship",
          emergencyContactPhone: "emergency_contact_phone",
          dietaryRestrictions: "dietary_restrictions",
          otherAllergies: "other_allergies",
          hasEpipen: "has_epipen",
          tshirtSize: "tshirt_size",
          adminTitle: "admin_title",
          referredByUserId: "referred_by_user_id",
          socialMedia: "social_media",
          showSocialsInDirectory: "show_socials_in_directory",
          directoryNameDisplay: "directory_name_display",
          teamInterests: "team_interests",
          homeCity: "home_city",
        };
        for (const [key, newVal] of Object.entries(snakeCaseUpdates)) {
          // Find the camelCase key to look up in `before`
          const camelKey = Object.entries(camelToSnake).find(([, v]) => v === key)?.[0] ?? key;
          const oldVal = (before as Record<string, unknown>)[camelKey];
          if (JSON.stringify(oldVal) !== JSON.stringify(newVal)) {
            changes[key] = { from: oldVal, to: newVal };
          }
        }
        if (Object.keys(changes).length > 0) {
          await db.insert(profileEditLogs).values({
            profileId,
            editorUserId: user.id,
            changes: changes as Record<string, Json>,
            orgId,
          });
        }
      }

      logInfo(`Admin ${user.id} updated profile ${profileId}`, {
        action: "updateProfileFull",
        extra: { adminId: user.id, profileId },
      });

      invalidate.adminProfiles();
      invalidate.memberProfile();
      track(user.id, EVENTS.PROFILE_UPDATED_ADMIN, { profileId });
    },
    { action: "updateProfileFull" },
  );
}

export async function getProfileEditHistory(profileId: string) {
  const { orgId } = await requireAdminContext();

  try {
    const data = await db.query.profileEditLogs.findMany({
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
    const editors = await db.query.profiles.findMany({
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
}

export async function getProfileById(profileId: string) {
  const { orgId } = await requireAdminContext();

  try {
    const profile = await db.query.profiles.findFirst({
      where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
    });

    return profile ?? null;
  } catch (error) {
    logError(error, { action: "getProfileById" });
    return null;
  }
}

export async function deleteProfile(profileId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, userId } = await requireAdminContext();

      // Fetch clerkUserId and email before deleting
      const profile = await db.query.profiles.findFirst({
        where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
        columns: { clerkUserId: true, email: true },
      });

      // Delete related records first (cascades should handle most, but being explicit)
      await db.delete(applications).where(and(eq(applications.userId, profileId), eq(applications.orgId, orgId)));
      await db.delete(shiftSignups).where(and(eq(shiftSignups.userId, profileId), eq(shiftSignups.orgId, orgId)));

      // Delete from Clerk if linked, otherwise just deactivate
      if (profile?.clerkUserId) {
        const clerk = await clerkClient();
        await clerk.users.deleteUser(profile.clerkUserId);
      } else {
        // No Clerk user linked (e.g. imported profile) — delete the profile record directly
        await db.delete(profiles).where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));
      }

      // Fire-and-forget: remove from Resend contact list without delaying the response
      if (profile?.email && process.env.RESEND_API_KEY) {
        const { enqueueResendFireAndForget, getResend } = await import("@playa-os/portal-data/email/resend-client");
        const resend = getResend();
        enqueueResendFireAndForget(() => resend.contacts.remove({ email: profile.email }));
      }

      invalidate.adminProfiles();
      track(userId, EVENTS.PROFILE_DELETED, { profileId });
    },
    { action: "deleteProfile" },
  );
}

// Alias for backward compatibility
export const deleteMember = deleteProfile;
