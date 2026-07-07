import { transitionApplicationForOrg } from "@playa-os/portal-data/applications/transition";
import { TRPCError } from "@trpc/server";
import { and, desc, eq, inArray, isNotNull, isNull, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";

// Schema tables imported from shared packages/db (relative path within monorepo)
import {
  applicationAuditLogs,
  applications,
  interviewerWorkload,
  profiles,
} from "../../../../../packages/db/src/schema/schema";
import { protectedProcedure, publicProcedure, router } from "../trpc";

// Zod schema matching ApplicationFormData from src/app/(app)/(public)/apply/schemas.ts
const applicationFormDataSchema = z.object({
  acknowledged_expectations: z.literal(true),
  first_name: z.string().min(1),
  last_name: z.string().min(1),
  email: z.string().email(),
  phone: z.string().min(10),
  referral_code: z.string().optional(),
  socials: z.string().optional(),
  birthday: z.string().min(1),
  hometown: z.string().min(1),
  how_heard: z.string().min(1),
  burning_man_before: z.enum(["yes", "no"]),
  burning_man_years: z.string().optional(),
  shelter_type: z.enum(["joining_rv", "bringing_rv", "shiftpod_tent", "car", "truck", "van", "unsure"]),
  shelter_mates: z.string().optional(),
  ticket_status: z.enum(["looking", "have_ticket", "unsure"]),
  build_available: z.boolean(),
  build_skills: z.string().optional(),
  strike_available: z.boolean(),
  strike_help: z.string().optional(),
  about_yourself: z.string().min(50),
  agrees_to_principles: z.literal(true),
});

const applicationFiltersSchema = z.object({
  status: z.string().optional(),
  search: z.string().optional(),
  virginBurner: z.boolean().optional(),
  hasReferral: z.boolean().optional(),
});

// Camp capacity from env (0 = no limit)
const CAMP_CAPACITY = parseInt(process.env.CAMP_CAPACITY || "0", 10);

/** Map the shared transition core's error codes to tRPC error codes (PLA-702). */
function throwOnTransitionFailure(result: { ok: false; code: string; error: string }): never {
  throw new TRPCError({
    code:
      result.code === "not_found"
        ? "NOT_FOUND"
        : result.code === "capacity"
          ? "CONFLICT"
          : result.code === "internal"
            ? "INTERNAL_SERVER_ERROR"
            : "BAD_REQUEST",
    message: result.error,
  });
}

export const applicationsRouter = router({
  // ─── Admin procedures (from src/app/(app)/(portal)/admin/applications/actions.ts) ───

  getApprovedCount: protectedProcedure.query(async ({ ctx }) => {
    const { dbAdmin, orgId } = ctx;
    const currentYear = new Date().getFullYear();

    const result = await dbAdmin
      .select({ count: sql<number>`count(*)::int` })
      .from(applications)
      .where(
        and(eq(applications.orgId, orgId), eq(applications.year, currentYear), eq(applications.status, "approved")),
      );

    return result[0]?.count ?? 0;
  }),

  checkCapacity: protectedProcedure.query(async ({ ctx }) => {
    const { dbAdmin, orgId } = ctx;

    if (CAMP_CAPACITY <= 0) {
      return { atCapacity: false, current: 0, limit: 0 };
    }

    const currentYear = new Date().getFullYear();
    const result = await dbAdmin
      .select({ count: sql<number>`count(*)::int` })
      .from(applications)
      .where(
        and(eq(applications.orgId, orgId), eq(applications.year, currentYear), eq(applications.status, "approved")),
      );

    const current = result[0]?.count ?? 0;
    return {
      atCapacity: current >= CAMP_CAPACITY,
      current,
      limit: CAMP_CAPACITY,
    };
  }),

  list: protectedProcedure.input(applicationFiltersSchema.optional()).query(async ({ ctx, input }) => {
    const { dbAdmin, orgId } = ctx;
    const filters = input || {};
    const currentYear = new Date().getFullYear();

    const referredByProfile = alias(profiles, "referred_by_profile");

    const conditions: SQL[] = [eq(applications.orgId, orgId), eq(applications.year, currentYear)];

    if (filters.status && filters.status !== "all") {
      conditions.push(eq(applications.status, filters.status));
    }

    if (filters.virginBurner !== undefined) {
      conditions.push(eq(applications.burningManBefore, !filters.virginBurner));
    }

    if (filters.hasReferral !== undefined) {
      if (filters.hasReferral) {
        conditions.push(isNotNull(applications.referredByUserId));
      } else {
        conditions.push(isNull(applications.referredByUserId));
      }
    }

    const rows = await dbAdmin
      .select({
        application: applications,
        profile: {
          id: profiles.id,
          name: profiles.name,
          email: profiles.email,
          phone: profiles.phone,
        },
        referred_by: {
          id: referredByProfile.id,
          name: referredByProfile.name,
        },
      })
      .from(applications)
      .leftJoin(profiles, eq(applications.userId, profiles.id))
      .leftJoin(referredByProfile, eq(applications.referredByUserId, referredByProfile.id))
      .where(and(...conditions))
      .orderBy(desc(applications.createdAt));

    // Flatten to match the shape callers expect
    const data = rows.map((row) => ({
      ...row.application,
      profile: row.profile,
      referred_by: row.referred_by,
    }));

    // Client-side search filter (for name/email)
    if (filters.search) {
      const searchLower = filters.search.toLowerCase();
      return data.filter((app) => {
        const profile = app.profile as { name?: string | null; email?: string } | null;
        return (
          profile?.name?.toLowerCase().includes(searchLower) || profile?.email?.toLowerCase().includes(searchLower)
        );
      });
    }

    return data;
  }),

  sendInterviewInvite: protectedProcedure
    .input(z.object({ applicationId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const { dbAdmin, orgId, profileId: actorUserId } = ctx;
      if (!orgId || !actorUserId) throw new TRPCError({ code: "UNAUTHORIZED" });
      const result = await transitionApplicationForOrg({
        db: dbAdmin,
        orgId,
        applicationId: input.applicationId,
        to: "invite_sent",
        actorProfileId: actorUserId,
      });
      if (!result.ok) throwOnTransitionFailure(result);
      return { success: true };
    }),

  approve: protectedProcedure.input(z.object({ applicationId: z.string() })).mutation(async ({ ctx, input }) => {
    const { dbAdmin, orgId, profileId: actorUserId } = ctx;
    if (!orgId || !actorUserId) throw new TRPCError({ code: "UNAUTHORIZED" });
    const result = await transitionApplicationForOrg({
      db: dbAdmin,
      orgId,
      applicationId: input.applicationId,
      to: "approved",
      actorProfileId: actorUserId,
    });
    if (!result.ok) {
      throw new TRPCError({
        code:
          result.code === "not_found"
            ? "NOT_FOUND"
            : result.code === "capacity"
              ? "CONFLICT"
              : result.code === "internal"
                ? "INTERNAL_SERVER_ERROR"
                : "BAD_REQUEST",
        message: result.error,
      });
    }
    return { success: true };
  }),

  reject: protectedProcedure
    .input(z.object({ applicationId: z.string(), reason: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const { dbAdmin, orgId, profileId: actorUserId } = ctx;
      if (!orgId || !actorUserId) throw new TRPCError({ code: "UNAUTHORIZED" });
      const result = await transitionApplicationForOrg({
        db: dbAdmin,
        orgId,
        applicationId: input.applicationId,
        to: "rejected",
        actorProfileId: actorUserId,
        rejectionReason: input.reason,
      });
      if (!result.ok) throwOnTransitionFailure(result);
      return { success: true };
    }),

  waitlist: protectedProcedure
    .input(z.object({ applicationId: z.string(), reason: z.string().optional() }))
    .mutation(async ({ ctx, input }) => {
      const { dbAdmin, orgId, profileId: actorUserId } = ctx;
      if (!orgId || !actorUserId) throw new TRPCError({ code: "UNAUTHORIZED" });
      const result = await transitionApplicationForOrg({
        db: dbAdmin,
        orgId,
        applicationId: input.applicationId,
        to: "waitlisted",
        actorProfileId: actorUserId,
        rejectionReason: input.reason,
      });
      if (!result.ok) throwOnTransitionFailure(result);
      return { success: true };
    }),

  assignInterviewer: protectedProcedure
    .input(z.object({ applicationId: z.string(), interviewerId: z.string().nullable() }))
    .mutation(async ({ ctx, input }) => {
      const { dbAdmin, orgId, profileId: actorUserId } = ctx;
      const { applicationId, interviewerId: interviewerIdParam } = input;

      await dbAdmin
        .update(applications)
        .set({ assignedInterviewerId: interviewerIdParam })
        .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)));

      await dbAdmin.insert(applicationAuditLogs).values({
        applicationId,
        actorUserId,
        action: "interviewer_assigned",
        details: { interviewer_id: interviewerIdParam },
        orgId,
      });

      // TODO: Replace with SNS/workers push notification for interviewer assignment

      return { success: true };
    }),

  markInterviewComplete: protectedProcedure
    .input(z.object({ applicationId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const { dbAdmin, orgId, profileId: actorUserId } = ctx;
      if (!orgId || !actorUserId) throw new TRPCError({ code: "UNAUTHORIZED" });
      const result = await transitionApplicationForOrg({
        db: dbAdmin,
        orgId,
        applicationId: input.applicationId,
        to: "interviewed",
        actorProfileId: actorUserId,
      });
      if (!result.ok) throwOnTransitionFailure(result);
      return { success: true };
    }),

  addRedFlag: protectedProcedure
    .input(z.object({ applicationId: z.string(), flag: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const { dbAdmin, orgId, profileId: actorUserId } = ctx;
      const { applicationId, flag } = input;

      // Read current red flags
      const [application] = await dbAdmin
        .select({ interviewRedFlags: applications.interviewRedFlags })
        .from(applications)
        .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)));

      if (!application) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Application not found" });
      }

      const existingFlags = (application.interviewRedFlags as Record<string, unknown>[]) || [];
      const newFlag = {
        flag,
        logged_by: actorUserId,
        logged_at: new Date().toISOString(),
      };

      await dbAdmin
        .update(applications)
        .set({
          interviewRedFlags: [...existingFlags, newFlag],
        })
        .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)));

      await dbAdmin.insert(applicationAuditLogs).values({
        applicationId,
        actorUserId,
        action: "red_flag_added",
        details: { flag },
        orgId,
      });

      return { success: true };
    }),

  getAdminUsers: protectedProcedure.query(async ({ ctx }) => {
    const { dbAdmin, orgId } = ctx;

    const admins = await dbAdmin
      .select({ id: profiles.id, name: profiles.name })
      .from(profiles)
      .where(and(eq(profiles.role, "admin"), eq(profiles.orgId, orgId)))
      .orderBy(profiles.name);

    return admins;
  }),

  getInterviewerWorkload: protectedProcedure.query(async ({ ctx }) => {
    const { dbAdmin } = ctx;

    // Note: the interviewer_workload view does not include org_id in its SQL projection,
    // so we cannot filter by orgId here. The view already scopes to current year.
    const workload = await dbAdmin.select().from(interviewerWorkload).orderBy(interviewerWorkload.pendingInterviews);

    return workload;
  }),

  addInterviewNote: protectedProcedure
    .input(z.object({ applicationId: z.string(), note: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const { dbAdmin, orgId, profileId: actorUserId } = ctx;
      const { applicationId, note } = input;

      if (!actorUserId) throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found" });

      // Get actor profile name
      const [actorProfile] = await dbAdmin
        .select({ id: profiles.id, name: profiles.name })
        .from(profiles)
        .where(and(eq(profiles.id, actorUserId), eq(profiles.orgId, orgId)));

      // Read current notes
      const [application] = await dbAdmin
        .select({ interviewerNotes: applications.interviewerNotes })
        .from(applications)
        .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)));

      if (!application) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Application not found" });
      }

      const existingNotes = (application.interviewerNotes as Record<string, unknown>[]) || [];
      const newNote = {
        interviewer: actorProfile?.name || "Unknown",
        date: new Date().toISOString(),
        note,
      };

      await dbAdmin
        .update(applications)
        .set({
          interviewerNotes: [...existingNotes, newNote],
        })
        .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)));

      await dbAdmin.insert(applicationAuditLogs).values({
        applicationId,
        actorUserId,
        action: "note_added",
        details: { interviewer: actorProfile?.name || "Unknown" },
        orgId,
      });

      return { success: true };
    }),

  // ─── Public procedures (from src/app/(app)/(public)/apply/actions.ts) ───

  submit: publicProcedure.input(applicationFormDataSchema).mutation(async ({ ctx, input }) => {
    const { dbAdmin } = ctx;
    const orgId = ctx.orgId;
    if (!orgId) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Org context required (x-org-host header)" });
    }
    const formData = input;
    const currentYear = new Date().getFullYear();

    // Check if profile already exists for this email
    const [existingProfile] = await dbAdmin
      .select({ id: profiles.id, status: profiles.status })
      .from(profiles)
      .where(and(eq(profiles.email, formData.email), eq(profiles.orgId, orgId)));

    if (existingProfile) {
      // Check if there's already a submitted application for this year
      const [existingApp] = await dbAdmin
        .select({ status: applications.status })
        .from(applications)
        .where(
          and(
            eq(applications.userId, existingProfile.id),
            eq(applications.year, currentYear),
            eq(applications.orgId, orgId),
          ),
        );

      if (existingApp && existingApp.status !== "draft") {
        throw new TRPCError({ code: "CONFLICT", message: "An application already exists for this email" });
      }
    }

    // TODO: Create or link Supabase Auth users through the auth service.
    // For now, require existing profile (user must be pre-created via auth service)
    if (!existingProfile) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Profile not found. User must be created via auth service first.",
      });
    }

    const userId = existingProfile.id;

    // Update profile with latest info
    await dbAdmin
      .update(profiles)
      .set({
        firstName: formData.first_name,
        lastName: formData.last_name,
        phone: formData.phone,
        status: "pending",
        birthday: formData.birthday || null,
        homeCity: formData.hometown || null,
      })
      .where(and(eq(profiles.id, userId), eq(profiles.orgId, orgId)));

    // Create or update application (upsert to handle existing drafts)
    await dbAdmin
      .insert(applications)
      .values({
        userId,
        year: currentYear,
        howHeard: formData.how_heard,
        burningManBefore: formData.burning_man_before === "yes",
        burningManExperience: formData.burning_man_years || null,
        shelterType: formData.shelter_type,
        shelterMates: formData.shelter_mates || null,
        ticketStatus: formData.ticket_status,
        buildAvailable: formData.build_available,
        buildSkills: formData.build_skills || null,
        strikeAvailable: formData.strike_available,
        strikeHelp: formData.strike_help || null,
        whyJoin: formData.about_yourself,
        socials: formData.socials || null,
        agreesToPrinciples: true,
        status: "pending",
        draftStep: null,
        submittedAt: new Date().toISOString(),
        orgId,
      })
      .onConflictDoUpdate({
        target: [applications.userId, applications.year],
        set: {
          howHeard: formData.how_heard,
          burningManBefore: formData.burning_man_before === "yes",
          burningManExperience: formData.burning_man_years || null,
          shelterType: formData.shelter_type,
          shelterMates: formData.shelter_mates || null,
          ticketStatus: formData.ticket_status,
          buildAvailable: formData.build_available,
          buildSkills: formData.build_skills || null,
          strikeAvailable: formData.strike_available,
          strikeHelp: formData.strike_help || null,
          whyJoin: formData.about_yourself,
          socials: formData.socials || null,
          agreesToPrinciples: true,
          status: "pending",
          draftStep: null,
          submittedAt: new Date().toISOString(),
        },
      });

    // TODO: Replace with SES via workers service — send application received email
    // TODO: Replace with SNS/workers push notification service

    return { success: true };
  }),

  getReferrerByCode: publicProcedure.input(z.object({ code: z.string() })).query(async ({ ctx, input }) => {
    const { dbAdmin } = ctx;
    const orgId = ctx.orgId;
    if (!orgId) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Org context required (x-org-host header)" });
    }
    const { code } = input;

    const [referrer] = await dbAdmin
      .select({ id: profiles.id, name: profiles.name })
      .from(profiles)
      .where(
        and(eq(profiles.referralCode, code), inArray(profiles.role, ["member", "admin"]), eq(profiles.orgId, orgId)),
      );

    if (referrer) {
      return { id: referrer.id, displayName: referrer.name || "Unknown" };
    }

    return null;
  }),

  saveDraft: publicProcedure
    .input(
      z.object({
        email: z.string().email(),
        formData: applicationFormDataSchema.partial(),
        step: z.number().int().min(0),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { dbAdmin } = ctx;
      const orgId = ctx.orgId;
      if (!orgId) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Org context required (x-org-host header)" });
      }
      const { email, formData, step } = input;
      const currentYear = new Date().getFullYear();

      // Find existing profile by email
      const [existingProfile] = await dbAdmin
        .select({ id: profiles.id })
        .from(profiles)
        .where(and(eq(profiles.email, email), eq(profiles.orgId, orgId)));

      // TODO: Create or link Supabase Auth users through the auth service.
      if (!existingProfile) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Profile not found. User must be created via auth service first.",
        });
      }

      const userId = existingProfile.id;

      // Upsert draft application
      await dbAdmin
        .insert(applications)
        .values({
          userId,
          year: currentYear,
          status: "draft",
          draftStep: step,
          howHeard: formData.how_heard || null,
          burningManBefore: formData.burning_man_before === "yes",
          burningManExperience: formData.burning_man_years || null,
          shelterType: formData.shelter_type || null,
          shelterMates: formData.shelter_mates || null,
          ticketStatus: formData.ticket_status || null,
          buildAvailable: formData.build_available ?? null,
          buildSkills: formData.build_skills || null,
          strikeAvailable: formData.strike_available ?? null,
          strikeHelp: formData.strike_help || null,
          whyJoin: formData.about_yourself || null,
          socials: formData.socials || null,
          agreesToPrinciples: formData.agrees_to_principles ?? false,
          orgId,
        })
        .onConflictDoUpdate({
          target: [applications.userId, applications.year],
          set: {
            status: "draft",
            draftStep: step,
            howHeard: formData.how_heard || null,
            burningManBefore: formData.burning_man_before === "yes",
            burningManExperience: formData.burning_man_years || null,
            shelterType: formData.shelter_type || null,
            shelterMates: formData.shelter_mates || null,
            ticketStatus: formData.ticket_status || null,
            buildAvailable: formData.build_available ?? null,
            buildSkills: formData.build_skills || null,
            strikeAvailable: formData.strike_available ?? null,
            strikeHelp: formData.strike_help || null,
            whyJoin: formData.about_yourself || null,
            socials: formData.socials || null,
            agreesToPrinciples: formData.agrees_to_principles ?? false,
          },
        });

      // Update profile with provided info
      if (formData.first_name && formData.last_name) {
        await dbAdmin
          .update(profiles)
          .set({
            firstName: formData.first_name,
            lastName: formData.last_name,
            phone: formData.phone || undefined,
            birthday: formData.birthday || undefined,
            homeCity: formData.hometown || undefined,
          })
          .where(and(eq(profiles.id, userId), eq(profiles.orgId, orgId)));
      }

      return { success: true };
    }),

  getDraft: publicProcedure.input(z.object({ email: z.string().email() })).query(async ({ ctx, input }) => {
    const { dbAdmin } = ctx;
    const orgId = ctx.orgId;
    if (!orgId) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Org context required (x-org-host header)" });
    }
    const { email } = input;
    const currentYear = new Date().getFullYear();

    const [profile] = await dbAdmin
      .select({
        id: profiles.id,
        firstName: profiles.firstName,
        lastName: profiles.lastName,
        phone: profiles.phone,
        birthday: profiles.birthday,
        homeCity: profiles.homeCity,
      })
      .from(profiles)
      .where(and(eq(profiles.email, email), eq(profiles.orgId, orgId)));

    if (!profile) {
      return { draft: null };
    }

    const [application] = await dbAdmin
      .select()
      .from(applications)
      .where(
        and(
          eq(applications.userId, profile.id),
          eq(applications.year, currentYear),
          eq(applications.status, "draft"),
          eq(applications.orgId, orgId),
        ),
      );

    if (!application) {
      return { draft: null };
    }

    return {
      draft: {
        step: application.draftStep || 1,
        formData: {
          first_name: profile.firstName || "",
          last_name: profile.lastName || "",
          email,
          phone: profile.phone || "",
          birthday: profile.birthday || "",
          hometown: profile.homeCity || "",
          how_heard: application.howHeard || "",
          burning_man_before: application.burningManBefore ? "yes" : "no",
          burning_man_years: application.burningManExperience || "",
          shelter_type: application.shelterType || undefined,
          shelter_mates: application.shelterMates || "",
          ticket_status: application.ticketStatus || undefined,
          build_available: application.buildAvailable ?? false,
          build_skills: application.buildSkills || "",
          strike_available: application.strikeAvailable ?? false,
          strike_help: application.strikeHelp || "",
          about_yourself: application.whyJoin || "",
          socials: application.socials || "",
          agrees_to_principles: application.agreesToPrinciples ?? false,
        },
      },
    };
  }),

  getCurrentUserApplication: publicProcedure.query(async ({ ctx }) => {
    const { dbAdmin, user, orgId } = ctx;

    if (!user || !orgId) {
      return { status: "no_user" as const, email: null, draft: null };
    }

    // Resolve profile by Supabase user id and orgId.
    const [profile] = await dbAdmin
      .select({
        id: profiles.id,
        firstName: profiles.firstName,
        lastName: profiles.lastName,
        phone: profiles.phone,
        birthday: profiles.birthday,
        homeCity: profiles.homeCity,
      })
      .from(profiles)
      .where(and(eq(profiles.supabaseUserId, user.sub), eq(profiles.orgId, orgId)));

    if (!profile) {
      return { status: "no_application" as const, email: user.email, draft: null };
    }

    const currentYear = new Date().getFullYear();
    const [application] = await dbAdmin
      .select()
      .from(applications)
      .where(
        and(eq(applications.userId, profile.id), eq(applications.year, currentYear), eq(applications.orgId, orgId)),
      );

    if (!application) {
      return { status: "no_application" as const, email: user.email, draft: null };
    }

    // If submitted (not draft), return submitted status
    if (application.status !== "draft") {
      return { status: "submitted" as const, email: user.email, draft: null };
    }

    return {
      status: "draft" as const,
      email: user.email,
      draft: {
        step: application.draftStep || 1,
        formData: {
          first_name: profile.firstName || "",
          last_name: profile.lastName || "",
          email: user.email,
          phone: profile.phone || "",
          birthday: profile.birthday || "",
          hometown: profile.homeCity || "",
          how_heard: application.howHeard || "",
          burning_man_before: application.burningManBefore ? "yes" : "no",
          burning_man_years: application.burningManExperience || "",
          shelter_type: application.shelterType || undefined,
          shelter_mates: application.shelterMates || "",
          ticket_status: application.ticketStatus || undefined,
          build_available: application.buildAvailable ?? false,
          build_skills: application.buildSkills || "",
          strike_available: application.strikeAvailable ?? false,
          strike_help: application.strikeHelp || "",
          about_yourself: application.whyJoin || "",
          socials: application.socials || "",
          agrees_to_principles: application.agreesToPrinciples ?? false,
        },
      },
    };
  }),

  sendMagicLink: publicProcedure
    .input(z.object({ email: z.string().email(), marketingOptIn: z.boolean().optional() }))
    .mutation(async ({ ctx, input }) => {
      const { dbAdmin } = ctx;
      const orgId = ctx.orgId;
      if (!orgId) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Org context required (x-org-host header)" });
      }
      const { email, marketingOptIn } = input;

      // Store marketing opt-in preference if user opted in
      if (marketingOptIn) {
        const [existingProfile] = await dbAdmin
          .select({ id: profiles.id })
          .from(profiles)
          .where(and(eq(profiles.email, email), eq(profiles.orgId, orgId)));

        if (existingProfile) {
          await dbAdmin
            .update(profiles)
            .set({
              emailMarketingOptIn: true,
              marketingOptInAt: new Date().toISOString(),
            })
            .where(and(eq(profiles.id, existingProfile.id), eq(profiles.orgId, orgId)));
        }
      }

      // TODO: Wire passwordless auth delivery through the auth service.
      // This procedure only handles the marketing opt-in side-effect.

      return { success: true };
    }),
});
