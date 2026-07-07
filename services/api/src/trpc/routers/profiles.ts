import {
  applications,
  checkPlanLimit,
  type LimitName,
  memberCampYears,
  PlanLimitError,
  profileEditLogs,
  profiles,
  runWithCapGate,
  runWithOrgLock,
  shiftSignups,
  statusCountsAgainstAdminCap,
  statusCountsAgainstMemberCap,
  type Tx,
} from "@playa-os/db";
import { updateMemberForOrg } from "@playa-os/portal-data/members/admin";
import { TRPCError } from "@trpc/server";
import { and, count, desc, eq, ilike, inArray, ne, or, type SQL } from "drizzle-orm";
import { z } from "zod";

import { ApiError, ConflictError, ForbiddenError, NotFoundError } from "../../lib/errors";
import { adminProcedure, protectedProcedure, router } from "../trpc";

/**
 * Profiles router — member/admin profile management.
 *
 * Sources:
 *   - src/app/(app)/(portal)/admin/members/actions.ts
 *   - src/app/(app)/(portal)/member/profile/actions.ts
 */

// Maps PlanLimitError → TRPCError FORBIDDEN. Logs billing-relevant rejections at
// info level and gate-internal failures (DB errors, schema drift) at error level.
// TODO(obs): thread the Hono request context through the tRPC ctx so we can
// attach requestId + keyId here. Today these structured lines are correlated
// to a request by (orgId, path, near-timestamp) via log search.
function mapPlanLimitError(orgId: string, err: unknown): never {
  if (err instanceof PlanLimitError) {
    // biome-ignore lint/suspicious/noConsole: intentional structured logging — billing funnel signal
    console.info(
      JSON.stringify({
        level: "info",
        event: "plan_limit_rejected",
        timestamp: new Date().toISOString(),
        orgId,
        limitName: err.limitName,
        currentCount: err.currentCount,
        maxAllowed: err.maxAllowed,
        planName: err.planName,
      }),
    );
    throw new TRPCError({ code: "FORBIDDEN", message: err.message, cause: err });
  }
  // Domain errors from the action (ConflictError, NotFoundError, etc.) are expected
  // and don't indicate a gate malfunction — only truly unexpected errors are loud.
  if (!(err instanceof ApiError) && !(err instanceof TRPCError)) {
    // biome-ignore lint/suspicious/noConsole: intentional structured logging — gate-internal failure
    console.error(
      JSON.stringify({
        level: "error",
        event: "plan_limit_gate_error",
        timestamp: new Date().toISOString(),
        orgId,
        errorName: err instanceof Error ? err.name : typeof err,
        errorMessage: err instanceof Error ? err.message : String(err),
        errorStack: err instanceof Error ? err.stack : undefined,
      }),
    );
  }
  throw err;
}

// Wraps runWithCapGate and translates PlanLimitError → TRPCError FORBIDDEN.
async function runWithCapGateTRPC<T>(
  orgId: string,
  limitNames: LimitName | LimitName[],
  action: (tx: Tx) => Promise<T>,
): Promise<T> {
  return runWithCapGate(orgId, limitNames, action).catch((err) => mapPlanLimitError(orgId, err));
}

// Wraps runWithOrgLock (lock only, no cap check) and translates
// PlanLimitError → TRPCError FORBIDDEN so conditional checkPlanLimit calls
// inside the action are translated to the right tRPC error code.
async function runWithOrgLockTRPC<T>(orgId: string, action: (tx: Tx) => Promise<T>): Promise<T> {
  return runWithOrgLock(orgId, action).catch((err) => mapPlanLimitError(orgId, err));
}

// ── Profile status state machine (ported from src/lib/contracts/profile-status.ts) ──

const PROFILE_STATUSES = [
  "registered",
  "pending",
  "invite_sent",
  "interview_scheduled",
  "interviewed",
  "approved",
  "waitlisted",
  "active",
  "rejected",
  "inactive",
] as const;

type ProfileStatus = (typeof PROFILE_STATUSES)[number];

const PROFILE_TRANSITIONS: Record<ProfileStatus, ProfileStatus[]> = {
  registered: ["pending"],
  pending: ["invite_sent", "approved", "waitlisted", "rejected"],
  invite_sent: ["interview_scheduled", "interviewed", "approved", "waitlisted", "rejected"],
  interview_scheduled: ["interviewed", "approved", "waitlisted", "rejected"],
  interviewed: ["approved", "waitlisted", "rejected"],
  waitlisted: ["approved", "rejected"],
  approved: ["active"],
  active: ["inactive"],
  rejected: [],
  inactive: ["active"],
};

function assertValidProfileStatus(status: string): asserts status is ProfileStatus {
  if (!PROFILE_STATUSES.includes(status as ProfileStatus)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `Invalid profile status: ${status}. Valid: [${PROFILE_STATUSES.join(", ")}]`,
    });
  }
}

function assertValidProfileTransition(from: ProfileStatus | null, to: ProfileStatus): void {
  if (from === null) return;
  if (!PROFILE_TRANSITIONS[from]?.includes(to)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `Invalid status transition: ${from} → ${to}. Allowed: [${PROFILE_TRANSITIONS[from]?.join(", ") || "none"}]`,
    });
  }
}

import { upsertCampYear } from "./shared/camp-year";

// ── Zod schemas ──

const profileFormDataSchema = z.object({
  first_name: z.string().min(1),
  last_name: z.string().min(1),
  phone: z.string().optional(),
  referred_by_user_id: z.string().nullable().optional(),
  emergency_contact_name: z.string().optional(),
  emergency_contact_relationship: z.string().optional(),
  emergency_contact_phone: z.string().optional(),
  birthday: z.string().optional(),
  arrival_date: z.string().optional(),
  arrival_time: z.enum(["morning", "afternoon", "evening", ""]).optional(),
  departure_date: z.string().optional(),
  departure_time: z.enum(["morning", "afternoon", "evening", ""]).optional(),
  is_build_week: z.boolean().optional(),
  build_arrival_date: z.string().optional(),
  is_strike: z.boolean().optional(),
  transport_mode: z
    .enum(["personal_vehicle", "rv", "burner_bus", "burner_air", "private_plane", "rideshare", "other", "unsure"])
    .optional(),
  burner_bus_arrival_date: z.string().optional(),
  burner_bus_arrival_time: z.string().optional(),
  burner_air_arrival_date: z.string().optional(),
  burner_air_arrival_time: z.string().optional(),
  burner_air_departure_date: z.string().optional(),
  burner_air_departure_time: z.string().optional(),
  private_plane_arrival_date: z.string().optional(),
  private_plane_arrival_time: z.string().optional(),
  private_plane_departure_date: z.string().optional(),
  private_plane_departure_time: z.string().optional(),
  departure_transport_mode: z
    .enum(["personal_vehicle", "rv", "burner_bus", "burner_air", "private_plane", "rideshare", "other", "unsure"])
    .optional(),
  burner_bus_departure_date: z.string().optional(),
  burner_bus_departure_time: z.string().optional(),
  container_service: z.string().optional(),
  container_item_count: z.number().optional(),
  container_shipping_notes: z.string().optional(),
  dietary_restrictions: z.array(z.string()).optional(),
  other_allergies: z.string().optional(),
  has_epipen: z.boolean().optional(),
  wants_bike_rental: z.boolean().optional(),
  bike_type_preference: z.enum(["ebike", "pedal"]).optional(),
  tshirt_size: z.string().optional(),
  cook_or_clean_preference: z.enum(["cook", "clean", "no_preference"]).optional(),
  team_interests: z.array(z.string()).optional(),
  admin_title: z.string().optional(),
  playa_name: z.string().max(50).optional(),
  bio: z.string().max(500).optional(),
  home_city: z.string().optional(),
  social_media: z
    .object({
      instagram: z.string().optional(),
      twitter: z.string().optional(),
      tiktok: z.string().optional(),
      facebook: z.string().optional(),
    })
    .optional(),
  show_socials_in_directory: z.boolean().optional(),
  directory_name_display: z.enum(["name", "playa_name", "both"]).optional(),
  attendance_response: z.enum(["attending", "not_attending", "undecided"]).optional(),
  years_attended: z.array(z.number()).optional(),
});

type Json = string | number | boolean | null | { [key: string]: Json } | Json[];

/** Map a shared member core's error codes to tRPC error codes (PLA-702). */
function throwOnMemberFailure(result: { ok: false; code: string; error: string }): never {
  throw new TRPCError({
    code:
      result.code === "not_found"
        ? "NOT_FOUND"
        : result.code === "conflict"
          ? "CONFLICT"
          : result.code === "plan_limit"
            ? "PRECONDITION_FAILED"
            : result.code === "internal"
              ? "INTERNAL_SERVER_ERROR"
              : "BAD_REQUEST",
    message: result.error,
  });
}

export const profilesRouter = router({
  // ── Admin member management (src/app/(app)/(portal)/admin/members/actions.ts) ──

  /** Port from admin/members/actions.ts — getProfiles */
  list: adminProcedure
    .input(
      z
        .object({
          role: z.string().optional(),
          status: z.string().optional(),
          search: z.string().optional(),
          page: z.number().optional(),
          pageSize: z.number().optional(),
        })
        .optional(),
    )
    .query(async ({ input, ctx }) => {
      const page = input?.page ?? 0;
      const pageSize = input?.pageSize ?? 20;
      const offset = page * pageSize;

      const conditions: SQL[] = [eq(profiles.orgId, ctx.orgId)];

      if (input?.role && input.role !== "all") {
        conditions.push(eq(profiles.role, input.role));
      }

      if (input?.status && input.status !== "all") {
        conditions.push(eq(profiles.status, input.status));
      }

      if (input?.search) {
        const searchCondition = or(
          ilike(profiles.name, `%${input.search}%`),
          ilike(profiles.email, `%${input.search}%`),
        );
        if (searchCondition) {
          conditions.push(searchCondition);
        }
      }

      const where = and(...conditions);

      const [data, totalResult] = await Promise.all([
        ctx.dbAdmin
          .select({
            id: profiles.id,
            name: profiles.name,
            email: profiles.email,
            phone: profiles.phone,
            role: profiles.role,
            status: profiles.status,
            adminRoles: profiles.adminRoles,
            invitedAt: profiles.invitedAt,
            createdAt: profiles.createdAt,
          })
          .from(profiles)
          .where(where)
          .orderBy(desc(profiles.createdAt))
          .limit(pageSize)
          .offset(offset),
        ctx.dbAdmin.select({ count: count() }).from(profiles).where(where),
      ]);

      return { data: data ?? [], total: totalResult[0]?.count ?? 0 };
    }),

  /** Port from admin/members/actions.ts — getProfileById */
  getById: adminProcedure.input(z.object({ profileId: z.string() })).query(async ({ input, ctx }) => {
    const [profile] = await ctx.dbAdmin
      .select()
      .from(profiles)
      .where(and(eq(profiles.id, input.profileId), eq(profiles.orgId, ctx.orgId)))
      .limit(1);

    return profile ?? null;
  }),

  /** Port from admin/members/actions.ts — updateProfileRole */
  updateRole: adminProcedure
    .input(z.object({ profileId: z.string(), role: z.string() }))
    .mutation(async ({ input, ctx }) => {
      // Mirror the portal-side gate: an admin-cap check fires when a role is
      // promoted to admin or super_admin. Demotions to lower roles always pass.
      // Swaps within the admin tier (admin ↔ super_admin) skip the gate too —
      // countUsage("admins") already includes the profile being updated, so
      // the count wouldn't change and gating would block legitimate swaps at
      // capacity (Cursor Bugbot, PR #158).
      //
      // Profile is re-read inside the org lock to prevent TOCTOU: isPromotion
      // computed from stale pre-lock data could skip a now-required cap check
      // if another request changed the profile while we were waiting for the lock.
      if (input.role === "admin" || input.role === "super_admin") {
        await runWithOrgLockTRPC(ctx.orgId, async (tx) => {
          const [current] = await tx
            .select({ role: profiles.role, status: profiles.status })
            .from(profiles)
            .where(and(eq(profiles.id, input.profileId), eq(profiles.orgId, ctx.orgId)))
            .limit(1);
          // Surface a missing profile as NotFound rather than letting the gate
          // throw FORBIDDEN (which would mask a bad profileId) or letting the
          // UPDATE silently affect zero rows.
          if (!current) throw new NotFoundError("Profile", input.profileId);
          const isPromotion = current.role !== "admin" && current.role !== "super_admin";
          // Also skip when the profile's status doesn't count against the cap —
          // promoting a pending member to admin doesn't consume an admin slot.
          if (isPromotion && statusCountsAgainstAdminCap(current.status ?? "")) {
            await checkPlanLimit(ctx.orgId, "admins", tx);
          }
          await tx
            .update(profiles)
            .set({ role: input.role })
            .where(and(eq(profiles.id, input.profileId), eq(profiles.orgId, ctx.orgId)));
        });
        return;
      }
      const [profile] = await ctx.dbAdmin
        .select({ id: profiles.id })
        .from(profiles)
        .where(and(eq(profiles.id, input.profileId), eq(profiles.orgId, ctx.orgId)))
        .limit(1);
      if (!profile) throw new NotFoundError("Profile", input.profileId);
      await ctx.dbAdmin
        .update(profiles)
        .set({ role: input.role })
        .where(and(eq(profiles.id, input.profileId), eq(profiles.orgId, ctx.orgId)));
    }),

  /** Port from admin/members/actions.ts — updateProfileStatus */
  updateStatus: adminProcedure
    .input(z.object({ profileId: z.string(), status: z.string() }))
    .mutation(async ({ input, ctx }) => {
      assertValidProfileStatus(input.status);
      // Capture the narrowed type so async closures below can use ProfileStatus.
      // TypeScript's assertion-function narrowing doesn't carry into closures.
      const targetStatus = input.status;

      // Profile is re-read inside the org lock to prevent TOCTOU: wasCount
      // computed from stale pre-lock data could skip a now-required cap check
      // if another request changed the profile while we were waiting for the
      // lock. Gate fires only when the count goes UP (was not counted, now is).
      if (statusCountsAgainstMemberCap(targetStatus)) {
        await runWithOrgLockTRPC(ctx.orgId, async (tx) => {
          const [fresh] = await tx
            .select({ status: profiles.status, role: profiles.role })
            .from(profiles)
            .where(and(eq(profiles.id, input.profileId), eq(profiles.orgId, ctx.orgId)))
            .limit(1);
          if (!fresh) throw new NotFoundError("Profile", input.profileId);
          assertValidProfileTransition(fresh.status as ProfileStatus, targetStatus);
          if (!statusCountsAgainstMemberCap(fresh.status ?? "")) {
            await checkPlanLimit(ctx.orgId, "members", tx);
          }
          // Also gate admin cap when transitioning an admin-role profile into a
          // counted status — mirrors countUsage("admins") which filters by both
          // role and status so this is the only place that could bypass it.
          if (
            (fresh.role === "admin" || fresh.role === "super_admin") &&
            !statusCountsAgainstAdminCap(fresh.status ?? "")
          ) {
            await checkPlanLimit(ctx.orgId, "admins", tx);
          }
          await tx
            .update(profiles)
            .set({ status: targetStatus })
            .where(and(eq(profiles.id, input.profileId), eq(profiles.orgId, ctx.orgId)));
        });
        return;
      }

      const [profile] = await ctx.dbAdmin
        .select({ status: profiles.status })
        .from(profiles)
        .where(and(eq(profiles.id, input.profileId), eq(profiles.orgId, ctx.orgId)))
        .limit(1);
      if (!profile) throw new NotFoundError("Profile", input.profileId);
      assertValidProfileTransition(profile.status as ProfileStatus, targetStatus);
      await ctx.dbAdmin
        .update(profiles)
        .set({ status: targetStatus })
        .where(and(eq(profiles.id, input.profileId), eq(profiles.orgId, ctx.orgId)));
    }),

  /** Port from admin/members/actions.ts — updateProfile (admin partial update) */
  updatePartial: adminProcedure
    .input(
      z.object({
        profileId: z.string(),
        data: z.object({
          first_name: z.string().optional(),
          last_name: z.string().optional(),
          phone: z.string().nullable().optional(),
        }),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const result = await updateMemberForOrg({
        db: ctx.dbAdmin,
        orgId: ctx.orgId,
        actorProfileId: ctx.profileId ?? "",
        profileId: input.profileId,
        firstName: input.data.first_name,
        lastName: input.data.last_name,
        phone: input.data.phone,
      });
      if (!result.ok) throwOnMemberFailure(result);
    }),

  /** Port from admin/members/actions.ts — updateAdminRoles */
  updateAdminRoles: adminProcedure
    .input(z.object({ profileId: z.string(), adminRoles: z.array(z.string()) }))
    .mutation(async ({ input, ctx }) => {
      await ctx.dbAdmin
        .update(profiles)
        .set({ adminRoles: input.adminRoles })
        .where(and(eq(profiles.id, input.profileId), eq(profiles.orgId, ctx.orgId)));
    }),

  /** Port from admin/members/actions.ts — inviteUser */
  invite: adminProcedure
    .input(
      z.object({
        firstName: z.string(),
        lastName: z.string(),
        email: z.string().email(),
        phone: z.string().optional(),
        role: z.string(),
        status: z.string(),
        virginBurner: z.boolean().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      // Supabase user provisioning is handled by the auth app/import flows.
      // This procedure creates the DB profile record only.

      // Mirror the portal-side gate: an approved/active invite consumes
      // the member cap; admin/super_admin invites in a counted status also
      // consume the admin cap. Both gates may fire (e.g. an active super_admin
      // invite). Predicates mirror countUsage so the two can never drift.
      const limitNames: LimitName[] = [];
      if (statusCountsAgainstMemberCap(input.status)) limitNames.push("members");
      if ((input.role === "admin" || input.role === "super_admin") && statusCountsAgainstAdminCap(input.status))
        limitNames.push("admins");

      const profileId = crypto.randomUUID();
      const profileValues = {
        id: profileId,
        email: input.email,
        firstName: input.firstName,
        lastName: input.lastName,
        phone: input.phone || null,
        role: input.role,
        status: input.status,
        burningManBefore: !(input.virginBurner ?? false),
        orgId: ctx.orgId,
        referralCode: crypto.randomUUID().slice(0, 8),
      };

      // Always run under the org lock — even when no cap limits apply, the lock
      // serialises concurrent invites for the same org and prevents the
      // check-then-insert race on the (orgId, email) pair.
      await runWithCapGateTRPC(ctx.orgId, limitNames, async (tx) => {
        const [existing] = await tx
          .select({ id: profiles.id })
          .from(profiles)
          .where(and(eq(profiles.email, input.email), eq(profiles.orgId, ctx.orgId)))
          .limit(1);
        if (existing) throw new ConflictError("A user with this email already exists in this organization");
        await tx.insert(profiles).values(profileValues).onConflictDoNothing();
      });

      return { profileId };
    }),

  /** Port from admin/members/actions.ts — updateProfileFull (admin full edit) */
  updateFull: adminProcedure
    .input(z.object({ profileId: z.string(), data: profileFormDataSchema }))
    .mutation(async ({ input, ctx }) => {
      const { profileId, data } = input;

      // Fetch current profile for diff computation
      const [before] = await ctx.dbAdmin
        .select()
        .from(profiles)
        .where(and(eq(profiles.id, profileId), eq(profiles.orgId, ctx.orgId)))
        .limit(1);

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

      await ctx.dbAdmin
        .update(profiles)
        .set(updates)
        .where(and(eq(profiles.id, profileId), eq(profiles.orgId, ctx.orgId)));

      await upsertCampYear(ctx.dbAdmin, profileId, currentYear, ctx.orgId, campYearFields);

      // Compute diff and insert audit log
      if (before) {
        const changes: Record<string, { from: unknown; to: unknown }> = {};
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

        for (const [key, newVal] of Object.entries(snakeCaseUpdates)) {
          const camelKey = Object.entries(camelToSnake).find(([, v]) => v === key)?.[0] ?? key;
          const oldVal = (before as Record<string, unknown>)[camelKey];
          if (JSON.stringify(oldVal) !== JSON.stringify(newVal)) {
            changes[key] = { from: oldVal, to: newVal };
          }
        }

        if (Object.keys(changes).length > 0 && ctx.profileId) {
          await ctx.dbAdmin.insert(profileEditLogs).values({
            profileId,
            editorUserId: ctx.profileId,
            changes: changes as Record<string, Json>,
            orgId: ctx.orgId,
          });
        }
      }
    }),

  /** Port from admin/members/actions.ts — getProfileEditHistory */
  getEditHistory: adminProcedure.input(z.object({ profileId: z.string() })).query(async ({ input, ctx }) => {
    const data = await ctx.dbAdmin
      .select({
        id: profileEditLogs.id,
        editorUserId: profileEditLogs.editorUserId,
        changes: profileEditLogs.changes,
        createdAt: profileEditLogs.createdAt,
      })
      .from(profileEditLogs)
      .where(and(eq(profileEditLogs.profileId, input.profileId), eq(profileEditLogs.orgId, ctx.orgId)))
      .orderBy(desc(profileEditLogs.createdAt))
      .limit(20);

    if (data.length === 0) return [];

    // Resolve editor names
    const editorIds = [...new Set(data.map((d) => d.editorUserId))];
    const editors = await ctx.dbAdmin
      .select({ id: profiles.id, name: profiles.name })
      .from(profiles)
      .where(and(inArray(profiles.id, editorIds), eq(profiles.orgId, ctx.orgId)));

    const editorMap = new Map(editors.map((e) => [e.id, e.name ?? "Unknown"]));

    return data.map((log) => ({
      id: log.id,
      editorName: editorMap.get(log.editorUserId) ?? "Unknown",
      changes: log.changes as Record<string, { from: unknown; to: unknown }>,
      createdAt: log.createdAt,
    }));
  }),

  /** Port from admin/members/actions.ts — deleteProfile */
  delete: adminProcedure.input(z.object({ profileId: z.string() })).mutation(async ({ input, ctx }) => {
    const { profileId } = input;

    // Verify profile exists in this org
    const [profile] = await ctx.dbAdmin
      .select({ id: profiles.id })
      .from(profiles)
      .where(and(eq(profiles.id, profileId), eq(profiles.orgId, ctx.orgId)))
      .limit(1);

    if (!profile) {
      throw new NotFoundError("Profile", profileId);
    }

    // Delete related records first (cascades should handle most, but being explicit)
    await ctx.dbAdmin
      .delete(applications)
      .where(and(eq(applications.userId, profileId), eq(applications.orgId, ctx.orgId)));
    await ctx.dbAdmin
      .delete(shiftSignups)
      .where(and(eq(shiftSignups.userId, profileId), eq(shiftSignups.orgId, ctx.orgId)));

    // Delete the profile record
    // Auth user deletion is handled by the auth service, not here.
    await ctx.dbAdmin.delete(profiles).where(and(eq(profiles.id, profileId), eq(profiles.orgId, ctx.orgId)));
  }),

  // ── Member self-service (src/app/(app)/(portal)/member/profile/actions.ts) ──

  /** Port from member/profile/actions.ts — updateProfile (self) */
  updateSelf: protectedProcedure.input(profileFormDataSchema).mutation(async ({ input, ctx }) => {
    const userId = ctx.profileId;
    if (!userId) {
      throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
    }

    const currentYear = new Date().getFullYear();

    // Write profile-only fields
    await ctx.dbAdmin
      .update(profiles)
      .set({
        firstName: input.first_name,
        lastName: input.last_name,
        phone: input.phone || null,
        emergencyContactName: input.emergency_contact_name || null,
        emergencyContactRelationship: input.emergency_contact_relationship || null,
        emergencyContactPhone: input.emergency_contact_phone || null,
        birthday: input.birthday || null,
        dietaryRestrictions: input.dietary_restrictions || [],
        otherAllergies: input.other_allergies || null,
        hasEpipen: input.has_epipen || false,
        tshirtSize: input.tshirt_size || null,
        teamInterests: input.team_interests || [],
        adminTitle: input.admin_title || null,
        playaName: input.playa_name || null,
        bio: input.bio || null,
        homeCity: input.home_city || null,
        referredByUserId: input.referred_by_user_id || null,
        socialMedia: input.social_media || null,
        showSocialsInDirectory: input.show_socials_in_directory || false,
        directoryNameDisplay: input.directory_name_display || "name",
      })
      .where(and(eq(profiles.id, userId), eq(profiles.orgId, ctx.orgId)));

    // Write year-scoped fields
    await upsertCampYear(ctx.dbAdmin, userId, currentYear, ctx.orgId, {
      arrivalDate: input.arrival_date || null,
      arrivalTime: input.arrival_time || null,
      departureDate: input.departure_date || null,
      departureTime: input.departure_time || null,
      isBuildWeek: input.is_build_week || false,
      buildArrivalDate: input.build_arrival_date || null,
      isStrike: input.is_strike || false,
      transportMode: input.transport_mode === "unsure" ? null : input.transport_mode || null,
      burnerBusArrivalDate: input.burner_bus_arrival_date || null,
      burnerBusArrivalTime: input.burner_bus_arrival_time || null,
      burnerAirArrivalDate: input.burner_air_arrival_date || null,
      burnerAirArrivalTime: input.burner_air_arrival_time || null,
      burnerAirDepartureDate: input.burner_air_departure_date || null,
      burnerAirDepartureTime: input.burner_air_departure_time || null,
      privatePlaneArrivalDate: input.private_plane_arrival_date || null,
      privatePlaneArrivalTime: input.private_plane_arrival_time || null,
      privatePlaneDepartureDate: input.private_plane_departure_date || null,
      privatePlaneDepartureTime: input.private_plane_departure_time || null,
      departureTransportMode:
        input.departure_transport_mode === "unsure" ? null : input.departure_transport_mode || null,
      burnerBusDepartureDate: input.burner_bus_departure_date || null,
      burnerBusDepartureTime: input.burner_bus_departure_time || null,
      containerService: input.container_service || null,
      containerItemCount: input.container_item_count || 0,
      containerShippingNotes: input.container_shipping_notes || null,
      wantsBikeRental: input.wants_bike_rental || false,
      bikeTypePreference: input.bike_type_preference || null,
      cookOrCleanPreference: input.cook_or_clean_preference || null,
      attendanceResponse: input.attendance_response,
    });
  }),

  /** Port from member/profile/actions.ts — getProfile (self) */
  getSelf: protectedProcedure.query(async ({ ctx }) => {
    const userId = ctx.profileId;
    if (!userId) {
      throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
    }

    const currentYear = new Date().getFullYear();

    const [[profile], [campYear], yearsAttendedRows] = await Promise.all([
      ctx.dbAdmin
        .select()
        .from(profiles)
        .where(and(eq(profiles.id, userId), eq(profiles.orgId, ctx.orgId)))
        .limit(1),
      ctx.dbAdmin
        .select()
        .from(memberCampYears)
        .where(
          and(
            eq(memberCampYears.userId, userId),
            eq(memberCampYears.year, currentYear),
            eq(memberCampYears.orgId, ctx.orgId),
          ),
        )
        .limit(1),
      ctx.dbAdmin
        .select({ year: memberCampYears.year })
        .from(memberCampYears)
        .where(and(eq(memberCampYears.userId, userId), eq(memberCampYears.orgId, ctx.orgId)))
        .orderBy(memberCampYears.year),
    ]);

    if (!profile) return null;

    const attendanceResponse = (campYear as Record<string, unknown> | undefined)?.attendanceResponse ?? null;
    const yearsAttended = yearsAttendedRows.map((r) => r.year);

    return {
      ...profile,
      ...campYear,
      attendance_response: attendanceResponse,
      is_attending_this_year: attendanceResponse === "attending",
      years_attended: yearsAttended,
    };
  }),

  /** Port from member/profile/actions.ts — searchMembers */
  search: protectedProcedure.input(z.object({ query: z.string().min(2) })).query(async ({ input, ctx }) => {
    const userId = ctx.profileId;

    const whereConditions = [eq(profiles.orgId, ctx.orgId), inArray(profiles.status, ["active", "pending"])];

    if (userId) {
      whereConditions.push(ne(profiles.id, userId));
    }

    const searchResults = await ctx.dbAdmin
      .select({ id: profiles.id, name: profiles.name })
      .from(profiles)
      .where(and(...whereConditions))
      .limit(50);

    // Filter by name in-app since ilike on generated columns requires raw SQL
    const filtered = searchResults.filter((p) => (p.name ?? "").toLowerCase().includes(input.query.toLowerCase()));

    return filtered.slice(0, 5).map((p) => ({
      id: p.id,
      displayName: p.name || "Unknown",
      fullName: p.name,
    }));
  }),

  /** Port from member/profile/actions.ts — getReferrerById */
  getReferrer: protectedProcedure.input(z.object({ referrerUserId: z.string() })).query(async ({ input, ctx }) => {
    if (!input.referrerUserId) return null;

    const [profile] = await ctx.dbAdmin
      .select({ id: profiles.id, name: profiles.name })
      .from(profiles)
      .where(and(eq(profiles.id, input.referrerUserId), eq(profiles.orgId, ctx.orgId)))
      .limit(1);

    if (!profile) return null;

    return { id: profile.id, displayName: profile.name || "Unknown", fullName: profile.name };
  }),

  /** Port from member/profile/actions.ts — uploadPhoto (presigned URL flow) */
  uploadPhoto: protectedProcedure
    .input(
      z.object({
        fileName: z.string(),
        fileType: z.string(),
        fileSize: z.number(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const userId = ctx.profileId;
      if (!userId) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
      }

      // Validate file type
      const ALLOWED_MIME_TYPES: Record<string, string> = {
        "image/jpeg": "jpg",
        "image/png": "png",
        "image/webp": "webp",
      };

      if (!ALLOWED_MIME_TYPES[input.fileType]) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "File must be a JPEG, PNG, or WebP image",
        });
      }

      if (input.fileSize > 5 * 1024 * 1024) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "File must be less than 5MB",
        });
      }

      // Note: In the API service, photo upload uses a two-step presigned URL flow.
      // The client calls this procedure to get a presigned URL, uploads directly to S3/R2,
      // then the URL is saved. For now, return metadata for the client to handle upload.
      const fileExt = ALLOWED_MIME_TYPES[input.fileType];
      const key = `${userId}.${fileExt}`;

      // TODO: Wire up S3 presigned URL generation when storage layer is migrated
      // For now, return the expected key so the client can coordinate with the storage API
      return {
        key,
        userId,
        message: "Photo upload presigned URL generation not yet wired — storage layer pending migration",
      };
    }),

  /** Port from member/profile/actions.ts — updateCommunicationPreferences */
  updateCommunicationPreferences: protectedProcedure
    .input(z.object({ emailMarketingOptIn: z.boolean() }))
    .mutation(async ({ input, ctx }) => {
      const userId = ctx.profileId;
      if (!userId) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
      }

      const updateData: Record<string, unknown> = {
        emailMarketingOptIn: input.emailMarketingOptIn,
      };

      // Track opt-in/opt-out timestamps for legal compliance
      if (input.emailMarketingOptIn) {
        updateData.marketingOptInAt = new Date().toISOString();
      } else {
        updateData.marketingOptOutAt = new Date().toISOString();
      }

      await ctx.dbAdmin
        .update(profiles)
        .set(updateData)
        .where(and(eq(profiles.id, userId), eq(profiles.orgId, ctx.orgId)));
    }),

  /** Port from member/profile/actions.ts — updateAdminNotificationPreferences */
  updateAdminNotificationPreferences: protectedProcedure
    .input(
      z.object({
        newApplications: z.boolean().optional(),
        memberChanges: z.boolean().optional(),
        paymentReceived: z.boolean().optional(),
        shiftUpdates: z.boolean().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const userId = ctx.profileId;
      if (!userId) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
      }

      // Verify user is an admin
      const [profile] = await ctx.dbAdmin
        .select({ role: profiles.role })
        .from(profiles)
        .where(and(eq(profiles.id, userId), eq(profiles.orgId, ctx.orgId)))
        .limit(1);

      if (!profile || !["admin", "super_admin"].includes(profile.role || "")) {
        throw new ForbiddenError("Not authorized");
      }

      await ctx.dbAdmin
        .update(profiles)
        .set({ adminNotificationPrefs: input })
        .where(and(eq(profiles.id, userId), eq(profiles.orgId, ctx.orgId)));
    }),
});
