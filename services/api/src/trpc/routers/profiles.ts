import {
  applications,
  checkPlanLimit,
  type LimitName,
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
import {
  PROFILE_STATUSES,
  PROFILE_TRANSITIONS,
  type ProfileStatus,
} from "@playa-os/portal-data/contracts/profile-status";
import { updateMemberForOrg } from "@playa-os/portal-data/members/admin";
import { TRPCError } from "@trpc/server";
import { and, count, desc, eq, ilike, inArray, or, type SQL } from "drizzle-orm";
import { z } from "zod";

import { ApiError, ConflictError, NotFoundError } from "../../lib/errors";
import { logger } from "../../lib/logger";
import { throwCoreFailure } from "../lib/core-errors";
import { adminProcedure, router } from "../trpc";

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
    // Billing funnel signal — structured info line.
    logger.info({
      level: "info",
      event: "plan_limit_rejected",
      timestamp: new Date().toISOString(),
      orgId,
      limitName: err.limitName,
      currentCount: err.currentCount,
      maxAllowed: err.maxAllowed,
      planName: err.planName,
    });
    throw new TRPCError({ code: "FORBIDDEN", message: err.message, cause: err });
  }
  // Domain errors from the action (ConflictError, NotFoundError, etc.) are expected
  // and don't indicate a gate malfunction — only truly unexpected errors are loud.
  if (!(err instanceof ApiError) && !(err instanceof TRPCError)) {
    logger.error({
      level: "error",
      event: "plan_limit_gate_error",
      timestamp: new Date().toISOString(),
      orgId,
      errorName: err instanceof Error ? err.name : typeof err,
      errorMessage: err instanceof Error ? err.message : String(err),
      errorStack: err instanceof Error ? err.stack : undefined,
    });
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

// ── Profile status state machine ──
// The authoritative status set + transitions live in the contracts package
// (@playa-os/portal-data/contracts/profile-status) and are imported above; these
// thin wrappers only re-express the contract's assertions as tRPC BAD_REQUEST
// errors (the contract throws its own ContractError). Keeping the state machine
// in one place stops the two copies from drifting (PLA-909).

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

import { profileSelfProcedures } from "./profiles-self";
import { getActiveCampYear, upsertCampYear } from "./shared/camp-year";
import { profileFormDataSchema } from "./shared/profile-schemas";

type Json = string | number | boolean | null | { [key: string]: Json } | Json[];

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
      if (!result.ok) throwCoreFailure(result);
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

      // Year-scoped fields go to member_camp_years, keyed off the active camp year.
      const currentYear = await getActiveCampYear(ctx.dbAdmin, ctx.orgId);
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

  // ── Member self-service — extracted to ./profiles-self (PLA-916) ──
  ...profileSelfProcedures,
});
