import { TRPCError } from "@trpc/server";
import { and, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";

// Import schema tables from packages/db via relative path
// (services/api does not yet declare @playa-os/db as a workspace dependency)
import {
  adminTeamMembers,
  adminTeams,
  availabilityOverrides,
  campSettings,
  campYears,
  discountCodes,
  feeTiers,
  givebutterWidgets,
  importantDates,
  interviewerAvailability,
  interviewers,
  organizations,
  orgIntegrations,
  pricingWindows,
} from "../../../../../packages/db/src/schema/schema";
import { NotFoundError, ValidationError } from "../../lib/errors";
import { protectedProcedure, router } from "../trpc";

// ── Camp year status transitions (ported from src/lib/contracts) ──

const CAMP_YEAR_STATUSES = ["planning", "active", "finalized"] as const;
type CampYearStatus = (typeof CAMP_YEAR_STATUSES)[number];

const CAMP_YEAR_TRANSITIONS: Record<CampYearStatus, CampYearStatus[]> = {
  planning: ["active"],
  active: ["finalized"],
  finalized: [],
};

function assertValidCampYearTransition(from: string, to: string): void {
  const allowed = CAMP_YEAR_TRANSITIONS[from as CampYearStatus];
  if (!allowed?.includes(to as CampYearStatus)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `Invalid camp year transition: ${from} → ${to}. Allowed: [${allowed?.join(", ") || "none"}]`,
    });
  }
}

// ── Helper: slug from name (ported from services actions) ──

function slugFromName(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, "") || "service"
  );
}

// ---------------------------------------------------------------------------
// settings.services
// Source: src/app/(app)/(portal)/admin/settings/services/actions.ts
// Note: camp_services table does not have a Drizzle schema definition,
// so we use raw SQL via sql template literals.
// ---------------------------------------------------------------------------
const servicesRouter = router({
  create: protectedProcedure
    .input(
      z.object({
        name: z.string().min(1),
        slug: z.string().optional(),
        description: z.string().nullable().optional(),
        sortOrder: z.number().int().default(0),
        navLabel: z.string().nullable().optional(),
        hasShifts: z.boolean().default(false),
        hasInventory: z.boolean().default(false),
        hasPlanning: z.boolean().default(false),
        hasTasks: z.boolean().default(false),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const slug = input.slug?.trim() || slugFromName(input.name);
      const description = input.description || null;
      const navLabel = input.navLabel || null;

      await ctx.dbAdmin.execute(sql`
        INSERT INTO camp_services (slug, name, description, sort_order, nav_label, has_shifts, has_inventory, has_planning, has_tasks, is_active, org_id)
        VALUES (${slug}, ${input.name}, ${description}, ${input.sortOrder}, ${navLabel}, ${input.hasShifts}, ${input.hasInventory}, ${input.hasPlanning}, ${input.hasTasks}, true, ${ctx.orgId})
      `);
    }),

  update: protectedProcedure
    .input(
      z.object({
        id: z.string(),
        name: z.string().optional(),
        description: z.string().nullable().optional(),
        sortOrder: z.number().int().optional(),
        isActive: z.boolean().optional(),
        hasShifts: z.boolean().optional(),
        hasInventory: z.boolean().optional(),
        hasPlanning: z.boolean().optional(),
        hasTasks: z.boolean().optional(),
        navLabel: z.string().nullable().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const parts: ReturnType<typeof sql>[] = [];

      if (input.name !== undefined) parts.push(sql`name = ${input.name}`);
      if (input.description !== undefined) parts.push(sql`description = ${input.description}`);
      if (input.sortOrder !== undefined) parts.push(sql`sort_order = ${input.sortOrder}`);
      if (input.isActive !== undefined) parts.push(sql`is_active = ${input.isActive}`);
      if (input.hasShifts !== undefined) parts.push(sql`has_shifts = ${input.hasShifts}`);
      if (input.hasInventory !== undefined) parts.push(sql`has_inventory = ${input.hasInventory}`);
      if (input.hasPlanning !== undefined) parts.push(sql`has_planning = ${input.hasPlanning}`);
      if (input.hasTasks !== undefined) parts.push(sql`has_tasks = ${input.hasTasks}`);
      if (input.navLabel !== undefined) parts.push(sql`nav_label = ${input.navLabel}`);

      if (parts.length === 0) return;

      const setClause = sql.join(parts, sql`, `);

      await ctx.dbAdmin.execute(
        sql`UPDATE camp_services SET ${setClause}, updated_at = NOW() WHERE id = ${input.id} AND org_id = ${ctx.orgId}`,
      );
    }),

  delete: protectedProcedure.input(z.object({ id: z.string() })).mutation(async ({ input, ctx }) => {
    await ctx.dbAdmin.execute(sql`DELETE FROM camp_services WHERE id = ${input.id} AND org_id = ${ctx.orgId}`);
  }),
});

// ---------------------------------------------------------------------------
// settings.teams
// Source: src/app/(app)/(portal)/admin/settings/teams/actions.ts
// ---------------------------------------------------------------------------
const teamsRouter = router({
  create: protectedProcedure
    .input(
      z.object({
        name: z.string().min(1),
        description: z.string().nullable().optional(),
        responsibilities: z.string().nullable().optional(),
        year: z.number().int(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await ctx.dbAdmin.insert(adminTeams).values({
        name: input.name,
        description: input.description || null,
        responsibilities: input.responsibilities || null,
        year: input.year,
        orgId: ctx.orgId,
      });
    }),

  update: protectedProcedure
    .input(
      z.object({
        teamId: z.string(),
        name: z.string().min(1),
        description: z.string().nullable().optional(),
        responsibilities: z.string().nullable().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await ctx.dbAdmin
        .update(adminTeams)
        .set({
          name: input.name,
          description: input.description || null,
          responsibilities: input.responsibilities || null,
        })
        .where(and(eq(adminTeams.id, input.teamId), eq(adminTeams.orgId, ctx.orgId)));
    }),

  delete: protectedProcedure.input(z.object({ teamId: z.string() })).mutation(async ({ input, ctx }) => {
    await ctx.dbAdmin.delete(adminTeams).where(and(eq(adminTeams.id, input.teamId), eq(adminTeams.orgId, ctx.orgId)));
  }),

  addMember: protectedProcedure
    .input(
      z.object({
        teamId: z.string(),
        userId: z.string(),
        role: z.string().default("member"),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await ctx.dbAdmin.insert(adminTeamMembers).values({
        teamId: input.teamId,
        userId: input.userId,
        role: input.role || "member",
        orgId: ctx.orgId,
      });
    }),

  removeMember: protectedProcedure.input(z.object({ memberId: z.string() })).mutation(async ({ input, ctx }) => {
    await ctx.dbAdmin
      .delete(adminTeamMembers)
      .where(and(eq(adminTeamMembers.id, input.memberId), eq(adminTeamMembers.orgId, ctx.orgId)));
  }),

  updateMemberRole: protectedProcedure
    .input(
      z.object({
        memberId: z.string(),
        role: z.string(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await ctx.dbAdmin
        .update(adminTeamMembers)
        .set({ role: input.role })
        .where(and(eq(adminTeamMembers.id, input.memberId), eq(adminTeamMembers.orgId, ctx.orgId)));
    }),
});

// ---------------------------------------------------------------------------
// settings.years
// Source: src/app/(app)/(portal)/admin/settings/years/actions.ts
// ---------------------------------------------------------------------------
const yearsRouter = router({
  finalize: protectedProcedure.input(z.object({ year: z.number().int() })).mutation(async ({ input, ctx }) => {
    const [row] = await ctx.dbAdmin
      .select({ status: campYears.status })
      .from(campYears)
      .where(and(eq(campYears.year, input.year), eq(campYears.orgId, ctx.orgId)))
      .limit(1);

    if (!row) {
      throw new NotFoundError("Camp year", String(input.year));
    }

    assertValidCampYearTransition(row.status, "finalized");

    await ctx.dbAdmin
      .update(campYears)
      .set({ status: "finalized", finalizedAt: new Date().toISOString() })
      .where(and(eq(campYears.year, input.year), eq(campYears.orgId, ctx.orgId)));
  }),

  beginNew: protectedProcedure.input(z.object({ currentYear: z.number().int() })).mutation(async ({ input, ctx }) => {
    const [row] = await ctx.dbAdmin
      .select({ status: campYears.status })
      .from(campYears)
      .where(and(eq(campYears.year, input.currentYear), eq(campYears.orgId, ctx.orgId)))
      .limit(1);

    if (!row) {
      throw new NotFoundError("Camp year", String(input.currentYear));
    }

    if (row.status !== "finalized") {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `Camp year ${input.currentYear} must be finalized before starting a new year`,
      });
    }

    // Call the rollover_year RPC function via raw SQL
    await ctx.dbAdmin.execute(sql`SELECT rollover_year(${input.currentYear}, ${input.currentYear + 1})`);
  }),

  saveLessonsLearned: protectedProcedure
    .input(
      z.object({
        year: z.number().int(),
        text: z.string(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await ctx.dbAdmin
        .update(campYears)
        .set({ lessonsLearned: input.text })
        .where(and(eq(campYears.year, input.year), eq(campYears.orgId, ctx.orgId)));
    }),
});

// ---------------------------------------------------------------------------
// settings.googleData
// Source: src/app/(app)/(portal)/admin/settings/google-data/actions.ts
// Note: These procedures require Google Calendar API access. The actual
// Google API calls are left as TODOs pending external service integration.
// ---------------------------------------------------------------------------
const googleDataRouter = router({
  getSummary: protectedProcedure.query(async () => {
    // TODO: Requires Google OAuth tokens and scope checking.
    // In the API service, Google integration will use a different auth flow.
    // Return a placeholder indicating the service is not yet wired.
    return {
      services: [
        { id: "calendar", name: "Google Calendar", connected: false, scopes: [], description: "Not connected" },
        { id: "drive", name: "Google Drive", connected: false, scopes: [], description: "Not connected" },
        { id: "contacts", name: "Google Contacts", connected: false, scopes: [], description: "Not connected" },
      ],
      tokenExpiresAt: null,
    };
  }),

  deleteCalendarSyncedEvents: protectedProcedure.input(z.object({ calendarId: z.string() })).mutation(async () => {
    // TODO: Requires Google Calendar API access to list and delete synced events.
    // Will need: getValidGoogleAccessToken, listEvents, cancelCalendarEvent.
    return { deleted: 0, total: 0 };
  }),

  getCalendarIds: protectedProcedure.query(async () => {
    // TODO: Requires Google Calendar API access to list calendars.
    // Will need: getValidGoogleAccessToken, listCalendars.
    return [];
  }),
});

// ---------------------------------------------------------------------------
// settings.pricing
// Source: src/app/(app)/(portal)/admin/settings/pricing/actions.ts
// ---------------------------------------------------------------------------
const pricingRouter = router({
  createWindow: protectedProcedure
    .input(
      z.object({
        feeTierId: z.string(),
        name: z.string().min(1),
        startsAt: z.string(),
        endsAt: z.string(),
        baseAmount: z.string(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const year = new Date().getFullYear();

      await ctx.dbAdmin.insert(pricingWindows).values({
        feeTierId: input.feeTierId,
        name: input.name,
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        baseAmount: input.baseAmount,
        year,
        orgId: ctx.orgId,
      });
    }),

  updateWindow: protectedProcedure
    .input(
      z.object({
        id: z.string(),
        name: z.string().min(1),
        startsAt: z.string(),
        endsAt: z.string(),
        baseAmount: z.string(),
        minAmount: z.string().nullable().optional(),
        maxAmount: z.string().nullable().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await ctx.dbAdmin
        .update(pricingWindows)
        .set({
          name: input.name,
          startsAt: input.startsAt,
          endsAt: input.endsAt,
          baseAmount: input.baseAmount,
          minAmount: input.minAmount ?? null,
          maxAmount: input.maxAmount ?? null,
        })
        .where(and(eq(pricingWindows.id, input.id), eq(pricingWindows.orgId, ctx.orgId)));
    }),
});

// ---------------------------------------------------------------------------
// settings.scheduling
// Source: src/app/(app)/(portal)/admin/settings/scheduling/actions.ts
// ---------------------------------------------------------------------------
const schedulingRouter = router({
  updateAvailability: protectedProcedure
    .input(
      z.object({
        interviewerId: z.string(),
        dayOfWeek: z.number().int().min(0).max(6),
        startTime: z.string(),
        endTime: z.string(),
        timezone: z.string(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      // Verify interviewer belongs to current user's org
      const [interviewer] = await ctx.dbAdmin
        .select({ id: interviewers.id, userId: interviewers.userId })
        .from(interviewers)
        .where(and(eq(interviewers.id, input.interviewerId), eq(interviewers.orgId, ctx.orgId)))
        .limit(1);

      if (!interviewer) {
        throw new NotFoundError("Interviewer", input.interviewerId);
      }

      const [row] = await ctx.dbAdmin
        .insert(interviewerAvailability)
        .values({
          interviewerId: input.interviewerId,
          dayOfWeek: input.dayOfWeek,
          startTime: input.startTime,
          endTime: input.endTime,
          timezone: input.timezone,
          orgId: ctx.orgId,
        })
        .returning();

      return {
        id: row.id,
        day_of_week: row.dayOfWeek,
        start_time: row.startTime,
        end_time: row.endTime,
        timezone: row.timezone,
      };
    }),

  deleteAvailability: protectedProcedure
    .input(z.object({ availabilityId: z.string() }))
    .mutation(async ({ input, ctx }) => {
      // Verify availability exists in this org
      const [availability] = await ctx.dbAdmin
        .select({ id: interviewerAvailability.id })
        .from(interviewerAvailability)
        .where(and(eq(interviewerAvailability.id, input.availabilityId), eq(interviewerAvailability.orgId, ctx.orgId)))
        .limit(1);

      if (!availability) {
        throw new NotFoundError("Availability", input.availabilityId);
      }

      await ctx.dbAdmin
        .delete(interviewerAvailability)
        .where(and(eq(interviewerAvailability.id, input.availabilityId), eq(interviewerAvailability.orgId, ctx.orgId)));
    }),

  addOverride: protectedProcedure
    .input(
      z.object({
        interviewerId: z.string(),
        overrideDate: z.string(),
        overrideType: z.enum(["block", "available"]),
        startTime: z.string().nullable(),
        endTime: z.string().nullable(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      // Verify interviewer belongs to current user's org
      const [interviewer] = await ctx.dbAdmin
        .select({ id: interviewers.id, userId: interviewers.userId })
        .from(interviewers)
        .where(and(eq(interviewers.id, input.interviewerId), eq(interviewers.orgId, ctx.orgId)))
        .limit(1);

      if (!interviewer) {
        throw new NotFoundError("Interviewer", input.interviewerId);
      }

      const [row] = await ctx.dbAdmin
        .insert(availabilityOverrides)
        .values({
          interviewerId: input.interviewerId,
          overrideDate: input.overrideDate,
          overrideType: input.overrideType,
          startTime: input.startTime,
          endTime: input.endTime,
          orgId: ctx.orgId,
        })
        .returning();

      return {
        id: row.id,
        override_date: row.overrideDate,
        override_type: row.overrideType,
        start_time: row.startTime,
        end_time: row.endTime,
        reason: row.reason,
      };
    }),

  deleteOverride: protectedProcedure.input(z.object({ overrideId: z.string() })).mutation(async ({ input, ctx }) => {
    // Verify override exists in this org
    const [override] = await ctx.dbAdmin
      .select({ id: availabilityOverrides.id })
      .from(availabilityOverrides)
      .where(and(eq(availabilityOverrides.id, input.overrideId), eq(availabilityOverrides.orgId, ctx.orgId)))
      .limit(1);

    if (!override) {
      throw new NotFoundError("Override", input.overrideId);
    }

    await ctx.dbAdmin
      .delete(availabilityOverrides)
      .where(and(eq(availabilityOverrides.id, input.overrideId), eq(availabilityOverrides.orgId, ctx.orgId)));
  }),

  updateSchedulingType: protectedProcedure
    .input(
      z.object({
        schedulingType: z.enum(["google", "external", "manual"]),
        externalUrl: z.string().url().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      // Validate external URL if provided
      if (input.schedulingType === "external" && input.externalUrl) {
        try {
          new URL(input.externalUrl);
        } catch {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Invalid URL format" });
        }
      }

      // Note: ctx.profileId may not be available in all contexts.
      // The upsert uses the user identity from context.
      const userId = ctx.profileId ?? ctx.user?.sub;
      if (!userId) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
      }

      const [data] = await ctx.dbAdmin
        .insert(interviewers)
        .values({
          userId,
          schedulingType: input.schedulingType,
          externalSchedulingUrl: input.schedulingType === "external" ? (input.externalUrl ?? null) : null,
          isActive: true,
          orgId: ctx.orgId,
        })
        .onConflictDoUpdate({
          target: [interviewers.userId],
          set: {
            schedulingType: input.schedulingType,
            externalSchedulingUrl: input.schedulingType === "external" ? (input.externalUrl ?? null) : null,
            isActive: true,
            updatedAt: new Date().toISOString(),
          },
        })
        .returning();

      return data;
    }),
});

// ---------------------------------------------------------------------------
// settings.branding
// Source: src/app/(app)/(portal)/admin/settings/branding/actions.ts
// ---------------------------------------------------------------------------
const brandingRouter = router({
  update: protectedProcedure
    .input(
      z.object({
        logoUrl: z.string().url().nullable(),
        heroUrl: z.string().url().nullable(),
        tagline: z.string().max(120).nullable(),
        description: z.string().max(500).nullable(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await ctx.dbAdmin
        .update(organizations)
        .set({
          logoUrl: input.logoUrl,
          heroUrl: input.heroUrl,
          tagline: input.tagline,
          description: input.description,
        })
        .where(eq(organizations.id, ctx.orgId));
    }),
});

// ---------------------------------------------------------------------------
// settings.cron
// Source: src/app/(app)/(portal)/admin/settings/cron/actions.ts
// ---------------------------------------------------------------------------
const cronRouter = router({
  updateRemindersEnabled: protectedProcedure
    .input(z.object({ enabled: z.boolean() }))
    .mutation(async ({ input, ctx }) => {
      const value = input.enabled ? "true" : "false";

      await ctx.dbAdmin
        .insert(campSettings)
        .values({
          orgId: ctx.orgId,
          key: "cron_reminders_enabled",
          value,
        })
        .onConflictDoUpdate({
          target: [campSettings.orgId, campSettings.key],
          set: { value },
        });
    }),
});

// ---------------------------------------------------------------------------
// settings.dates
// Source: src/app/(app)/(portal)/admin/settings/dates/actions.ts
// ---------------------------------------------------------------------------
const datesRouter = router({
  create: protectedProcedure
    .input(
      z.object({
        title: z.string().min(1),
        description: z.string(),
        date: z.string(),
        category: z.string(),
        notifyDays: z.string().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const year = new Date().getFullYear();

      const notifyDaysBefore = input.notifyDays
        ? input.notifyDays
            .split(",")
            .map((d) => parseInt(d.trim(), 10))
            .filter((n) => !Number.isNaN(n))
        : [];

      await ctx.dbAdmin.insert(importantDates).values({
        title: input.title,
        description: input.description,
        date: input.date,
        category: input.category,
        notifyDaysBefore,
        year,
        orgId: ctx.orgId,
      });
    }),

  update: protectedProcedure
    .input(
      z.object({
        id: z.string(),
        title: z.string().min(1),
        description: z.string(),
        date: z.string(),
        category: z.string(),
        isVisible: z.boolean(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await ctx.dbAdmin
        .update(importantDates)
        .set({
          title: input.title,
          description: input.description,
          date: input.date,
          category: input.category,
          isVisible: input.isVisible,
        })
        .where(and(eq(importantDates.id, input.id), eq(importantDates.orgId, ctx.orgId)));
    }),

  delete: protectedProcedure.input(z.object({ id: z.string() })).mutation(async ({ input, ctx }) => {
    await ctx.dbAdmin
      .delete(importantDates)
      .where(and(eq(importantDates.id, input.id), eq(importantDates.orgId, ctx.orgId)));
  }),
});

// ---------------------------------------------------------------------------
// settings.discounts
// Source: src/app/(app)/(portal)/admin/settings/discounts/actions.ts
// ---------------------------------------------------------------------------
const discountsRouter = router({
  create: protectedProcedure
    .input(
      z.object({
        code: z.string().min(1),
        description: z.string(),
        discountType: z.string(),
        discountValue: z.string(),
        maxUses: z.number().int().nullable().optional(),
        validFrom: z.string().nullable().optional(),
        validUntil: z.string().nullable().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const year = new Date().getFullYear();

      await ctx.dbAdmin.insert(discountCodes).values({
        code: input.code.toUpperCase(),
        description: input.description,
        discountType: input.discountType,
        discountValue: input.discountValue,
        maxUses: input.maxUses ?? null,
        validFrom: input.validFrom ?? null,
        validUntil: input.validUntil ?? null,
        year,
        orgId: ctx.orgId,
      });
    }),

  toggle: protectedProcedure
    .input(
      z.object({
        id: z.string(),
        isActive: z.boolean(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await ctx.dbAdmin
        .update(discountCodes)
        .set({ isActive: input.isActive })
        .where(and(eq(discountCodes.id, input.id), eq(discountCodes.orgId, ctx.orgId)));
    }),
});

// ---------------------------------------------------------------------------
// settings.fees
// Source: src/app/(app)/(portal)/admin/settings/fees/actions.ts
// ---------------------------------------------------------------------------
const feesRouter = router({
  createTier: protectedProcedure
    .input(
      z.object({
        name: z.string().min(1),
        displayName: z.string().min(1),
        amount: z.string(),
        guideline: z.string().nullable().optional(),
        description: z.string().nullable().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const name = input.name.trim().toLowerCase().replace(/\s+/g, "_");
      const year = new Date().getFullYear();

      if (!name || !input.displayName || Number.isNaN(parseFloat(input.amount))) {
        throw new ValidationError("Name, display name, and a valid amount are required");
      }

      await ctx.dbAdmin.insert(feeTiers).values({
        name,
        displayName: input.displayName,
        amount: input.amount,
        year,
        guideline: input.guideline ?? null,
        description: input.description ?? null,
        orgId: ctx.orgId,
      });
    }),

  updateTier: protectedProcedure
    .input(
      z.object({
        id: z.string(),
        displayName: z.string().min(1),
        amount: z.string(),
        guideline: z.string().nullable().optional(),
        description: z.string().nullable().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await ctx.dbAdmin
        .update(feeTiers)
        .set({
          displayName: input.displayName,
          amount: input.amount,
          guideline: input.guideline ?? null,
          description: input.description ?? null,
        })
        .where(and(eq(feeTiers.id, input.id), eq(feeTiers.orgId, ctx.orgId)));
    }),
});

// ---------------------------------------------------------------------------
// settings.givebutterWidgets
// Source: src/app/(app)/(portal)/admin/settings/givebutter-widgets/actions.ts
// ---------------------------------------------------------------------------
const givebutterWidgetsRouter = router({
  upsert: protectedProcedure
    .input(
      z.object({
        category: z.string(),
        tierKey: z.string(),
        widgetId: z.string().min(1),
        label: z.string().nullable().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const year = new Date().getFullYear();

      // Contract enforcement: validate category and widgetId format
      const validCategories = ["dues", "rv_addon", "donation"];
      if (!validCategories.includes(input.category)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Invalid widget category: ${input.category}. Valid: [${validCategories.join(", ")}]`,
        });
      }

      if (!/^[a-zA-Z0-9]+$/.test(input.widgetId)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Widget ID must be alphanumeric",
        });
      }

      await ctx.dbAdmin
        .insert(givebutterWidgets)
        .values({
          category: input.category,
          tierKey: input.tierKey,
          widgetId: input.widgetId,
          label: input.label ?? null,
          year,
          isActive: true,
          updatedAt: new Date().toISOString(),
          orgId: ctx.orgId,
        })
        .onConflictDoUpdate({
          target: [givebutterWidgets.category, givebutterWidgets.tierKey, givebutterWidgets.year],
          set: {
            widgetId: input.widgetId,
            label: input.label ?? null,
            isActive: true,
            updatedAt: new Date().toISOString(),
          },
        });
    }),

  delete: protectedProcedure.input(z.object({ id: z.string() })).mutation(async ({ input, ctx }) => {
    await ctx.dbAdmin
      .delete(givebutterWidgets)
      .where(and(eq(givebutterWidgets.id, input.id), eq(givebutterWidgets.orgId, ctx.orgId)));
  }),

  toggle: protectedProcedure
    .input(
      z.object({
        id: z.string(),
        isActive: z.boolean(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await ctx.dbAdmin
        .update(givebutterWidgets)
        .set({ isActive: input.isActive, updatedAt: new Date().toISOString() })
        .where(and(eq(givebutterWidgets.id, input.id), eq(givebutterWidgets.orgId, ctx.orgId)));
    }),
});

// ---------------------------------------------------------------------------
// settings.auth
// Source: src/app/(app)/(portal)/admin/settings/auth/actions.ts
// ---------------------------------------------------------------------------
const authRouter = router({
  updateSignInSettings: protectedProcedure
    .input(
      z.object({
        googleEnabled: z.boolean(),
        appleEnabled: z.boolean(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      // Upsert each setting individually — Drizzle's onConflictDoUpdate set
      // clause applies the same value to all rows in a batch insert, so we
      // run them separately to ensure each key gets its own value.
      await Promise.all([
        ctx.dbAdmin
          .insert(campSettings)
          .values({
            orgId: ctx.orgId,
            key: "auth_google_sign_in_enabled",
            value: input.googleEnabled ? "true" : "false",
          })
          .onConflictDoUpdate({
            target: [campSettings.orgId, campSettings.key],
            set: { value: input.googleEnabled ? "true" : "false" },
          }),
        ctx.dbAdmin
          .insert(campSettings)
          .values({
            orgId: ctx.orgId,
            key: "auth_apple_sign_in_enabled",
            value: input.appleEnabled ? "true" : "false",
          })
          .onConflictDoUpdate({
            target: [campSettings.orgId, campSettings.key],
            set: { value: input.appleEnabled ? "true" : "false" },
          }),
      ]);
    }),
});

// ---------------------------------------------------------------------------
// settings.integrations
// Source: src/app/(app)/(platform)/settings/integrations/actions.ts
// ---------------------------------------------------------------------------
const integrationsRouter = router({
  saveResend: protectedProcedure
    .input(
      z.object({
        apiKey: z.string().min(1).startsWith("re_"),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      // TODO: Encrypt credentials when crypto module is available in the API service.
      // For now, store the raw key. In production, use encryptCredentials().
      const credentials = { apiKey: input.apiKey };

      const [existing] = await ctx.dbAdmin
        .select({ id: orgIntegrations.id })
        .from(orgIntegrations)
        .where(and(isNull(orgIntegrations.orgId), eq(orgIntegrations.provider, "resend")))
        .limit(1);

      if (existing) {
        await ctx.dbAdmin
          .update(orgIntegrations)
          .set({
            credentials,
            isActive: true,
            verifiedAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          })
          .where(eq(orgIntegrations.id, existing.id));
      } else {
        await ctx.dbAdmin.insert(orgIntegrations).values({
          orgId: null,
          scope: "platform",
          provider: "resend",
          credentials,
          isActive: true,
          verifiedAt: new Date().toISOString(),
        });
      }

      return { success: true };
    }),

  saveSmtp: protectedProcedure
    .input(
      z.object({
        host: z.string().min(1),
        port: z.number().int().positive(),
        secure: z.boolean().default(false),
        user: z.string().min(1),
        pass: z.string().min(1),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      // TODO: Encrypt credentials when crypto module is available in the API service.
      const credentials = {
        host: input.host,
        port: input.port,
        secure: input.secure,
        user: input.user,
        pass: input.pass,
      };

      const [existing] = await ctx.dbAdmin
        .select({ id: orgIntegrations.id })
        .from(orgIntegrations)
        .where(and(isNull(orgIntegrations.orgId), eq(orgIntegrations.provider, "smtp")))
        .limit(1);

      if (existing) {
        await ctx.dbAdmin
          .update(orgIntegrations)
          .set({
            credentials,
            isActive: true,
            verifiedAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          })
          .where(eq(orgIntegrations.id, existing.id));
      } else {
        await ctx.dbAdmin.insert(orgIntegrations).values({
          orgId: null,
          scope: "platform",
          provider: "smtp",
          credentials,
          isActive: true,
          verifiedAt: new Date().toISOString(),
        });
      }

      return { success: true };
    }),

  disconnect: protectedProcedure.input(z.object({ provider: z.string() })).mutation(async ({ input, ctx }) => {
    await ctx.dbAdmin
      .delete(orgIntegrations)
      .where(and(isNull(orgIntegrations.orgId), eq(orgIntegrations.provider, input.provider)));

    return { success: true };
  }),
});

// ---------------------------------------------------------------------------
// Composed settings router
// ---------------------------------------------------------------------------
export const settingsRouter = router({
  services: servicesRouter,
  teams: teamsRouter,
  years: yearsRouter,
  googleData: googleDataRouter,
  pricing: pricingRouter,
  scheduling: schedulingRouter,
  branding: brandingRouter,
  cron: cronRouter,
  dates: datesRouter,
  discounts: discountsRouter,
  fees: feesRouter,
  givebutterWidgets: givebutterWidgetsRouter,
  auth: authRouter,
  integrations: integrationsRouter,
});
