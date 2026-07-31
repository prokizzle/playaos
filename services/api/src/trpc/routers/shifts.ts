import { memberCampYears, profiles, shelterAssignments, shiftSignups, shifts, shiftTypes } from "@playa-os/db/schema";
import { validateShiftAssignment } from "@playa-os/shared/shifts";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";

import { ConflictError, NotFoundError, ValidationError } from "../../lib/errors";
import { skippedSideEffectOnFrozenTrpc } from "../not-implemented";
import { adminProcedure, router } from "../trpc";
import { shiftAvailabilityProcedures } from "./shift-availability";

// Mirror of MAX_BULK_SHIFTS in the portal bulkCreateShifts action — keep dates × windows well under
// Postgres's 65535 bind-param ceiling and cap accidental/abusive mass inserts (admin-gated).
const MAX_BULK_SHIFTS = 500;

const shiftRoleSchema = z.enum([
  "lead",
  "grill_master",
  "batter_maker",
  "fluffer",
  "volunteer",
  "water",
  "pump_trucks",
  "placement",
  "power_hookup",
  "burn_barrel",
  "compost_recycling",
]);

export const shiftsRouter = router({
  // ---------------------------------------------------------------------------
  // Shift type CRUD
  // ---------------------------------------------------------------------------

  /** Port from src/app/(app)/(portal)/admin/shifts/actions.ts — createShiftType */
  createShiftType: adminProcedure
    .input(
      z.object({
        name: z.string(),
        description: z.string(),
        duration_hours: z.number(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await ctx.dbAdmin.insert(shiftTypes).values({
        name: input.name,
        description: input.description,
        durationHours: String(input.duration_hours),
        orgId: ctx.orgId,
      });
    }),

  /** Port from src/app/(app)/(portal)/admin/shifts/actions.ts — updateShiftType */
  updateShiftType: adminProcedure
    .input(
      z.object({
        shiftTypeId: z.string(),
        updates: z.object({
          name: z.string().optional(),
          description: z.string().optional(),
          duration_hours: z.number().optional(),
        }),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const updateValues: Record<string, unknown> = {};
      if (input.updates.name !== undefined) updateValues.name = input.updates.name;
      if (input.updates.description !== undefined) updateValues.description = input.updates.description;
      if (input.updates.duration_hours !== undefined) updateValues.durationHours = String(input.updates.duration_hours);

      await ctx.dbAdmin
        .update(shiftTypes)
        .set(updateValues)
        .where(and(eq(shiftTypes.id, input.shiftTypeId), eq(shiftTypes.orgId, ctx.orgId)));
    }),

  /** Port from src/app/(app)/(portal)/admin/shifts/actions.ts — deleteShiftType */
  deleteShiftType: adminProcedure.input(z.object({ shiftTypeId: z.string() })).mutation(async ({ input, ctx }) => {
    // Check if any shifts use this type
    const usageCount = await ctx.dbAdmin
      .select({ count: sql<number>`count(*)::int` })
      .from(shifts)
      .where(and(eq(shifts.shiftTypeId, input.shiftTypeId), eq(shifts.orgId, ctx.orgId)));

    if ((usageCount[0]?.count ?? 0) > 0) {
      throw new ConflictError(
        `Cannot delete: ${usageCount[0]?.count} shift(s) use this type. Delete those shifts first.`,
      );
    }

    await ctx.dbAdmin
      .delete(shiftTypes)
      .where(and(eq(shiftTypes.id, input.shiftTypeId), eq(shiftTypes.orgId, ctx.orgId)));
  }),

  // ---------------------------------------------------------------------------
  // Shift CRUD
  // ---------------------------------------------------------------------------

  /** Port from src/app/(app)/(portal)/admin/shifts/actions.ts — createShift */
  createShift: adminProcedure
    .input(
      z.object({
        shift_type_id: z.string(),
        shift_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD"),
        start_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Time must be HH:MM (24h)"),
        end_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Time must be HH:MM (24h)"),
        max_slots: z.number().int().min(1),
        notes: z.string().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      if (input.start_time >= input.end_time) {
        throw new ValidationError("End time must be after start time");
      }

      const shiftType = await ctx.dbAdmin.query.shiftTypes.findFirst({
        where: and(eq(shiftTypes.id, input.shift_type_id), eq(shiftTypes.orgId, ctx.orgId)),
        columns: { id: true },
      });
      if (!shiftType) throw new NotFoundError("Shift type");

      await ctx.dbAdmin.insert(shifts).values({
        shiftTypeId: input.shift_type_id,
        shiftDate: input.shift_date,
        startTime: input.start_time,
        endTime: input.end_time,
        maxSlots: input.max_slots,
        notes: input.notes ?? null,
        // Derive year from the shift date, not the server clock.
        year: Number(input.shift_date.slice(0, 4)),
        orgId: ctx.orgId,
      });
    }),

  /** Port from apps/portal/src/app/admin/shifts/shift-crud-actions.ts — bulkCreateShifts */
  bulkCreateShifts: adminProcedure
    .input(
      z.object({
        shiftTypeId: z.string(),
        dates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD")).min(1),
        windows: z
          .array(
            z.object({
              startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Time must be HH:MM (24h)"),
              endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Time must be HH:MM (24h)"),
              maxSlots: z.number().int().min(1),
            }),
          )
          .min(1),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      for (const window of input.windows) {
        if (window.startTime >= window.endTime) {
          throw new ValidationError("End time must be after start time");
        }
      }

      const uniqueSlots = new Set(input.windows.map((window) => `${window.startTime}-${window.endTime}`));
      if (uniqueSlots.size !== input.windows.length) {
        throw new ValidationError("Remove duplicate time windows (two windows share the same start and end time)");
      }

      if (input.dates.length * input.windows.length > MAX_BULK_SHIFTS) {
        throw new ValidationError(`Too many shifts to create at once (max ${MAX_BULK_SHIFTS})`);
      }

      const shiftType = await ctx.dbAdmin.query.shiftTypes.findFirst({
        where: and(eq(shiftTypes.id, input.shiftTypeId), eq(shiftTypes.orgId, ctx.orgId)),
        columns: { id: true },
      });
      if (!shiftType) throw new NotFoundError("Shift type");

      // One shift per (date × window); derive year from each date, not the server clock.
      const shiftValues = input.dates.flatMap((date) =>
        input.windows.map((window) => ({
          shiftTypeId: input.shiftTypeId,
          shiftDate: date,
          startTime: window.startTime,
          endTime: window.endTime,
          maxSlots: window.maxSlots,
          year: Number(date.slice(0, 4)),
          orgId: ctx.orgId,
        })),
      );

      await ctx.dbAdmin.insert(shifts).values(shiftValues);
    }),

  /** Port from src/app/(app)/(portal)/admin/shifts/actions.ts — deleteShift */
  deleteShift: adminProcedure.input(z.object({ shiftId: z.string() })).mutation(async ({ input, ctx }) => {
    // First delete signups to prevent orphaned data
    await ctx.dbAdmin
      .delete(shiftSignups)
      .where(and(eq(shiftSignups.shiftId, input.shiftId), eq(shiftSignups.orgId, ctx.orgId)));

    await ctx.dbAdmin.delete(shifts).where(and(eq(shifts.id, input.shiftId), eq(shifts.orgId, ctx.orgId)));
  }),

  /** Port from src/app/(app)/(portal)/admin/shifts/actions.ts — updateShift */
  updateShift: adminProcedure
    .input(
      z.object({
        shiftId: z.string(),
        updates: z.object({
          max_slots: z.number().optional(),
          notes: z.string().optional(),
          start_time: z.string().optional(),
          end_time: z.string().optional(),
        }),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const updateValues: Record<string, unknown> = {};
      if (input.updates.max_slots !== undefined) updateValues.maxSlots = input.updates.max_slots;
      if (input.updates.notes !== undefined) updateValues.notes = input.updates.notes;
      if (input.updates.start_time !== undefined) updateValues.startTime = input.updates.start_time;
      if (input.updates.end_time !== undefined) updateValues.endTime = input.updates.end_time;

      await ctx.dbAdmin
        .update(shifts)
        .set(updateValues)
        .where(and(eq(shifts.id, input.shiftId), eq(shifts.orgId, ctx.orgId)));
    }),

  // ---------------------------------------------------------------------------
  // Shift assignment
  // ---------------------------------------------------------------------------

  /** Port from src/app/(app)/(portal)/admin/shifts/actions.ts — assignUserToShift */
  assignUserToShift: adminProcedure
    .input(
      z.object({
        shiftId: z.string(),
        userId: z.string(),
        adminUserId: z.string(),
        forceAssign: z.boolean().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      // If not force-assigning, validate the assignment
      if (!input.forceAssign) {
        const [shift] = await ctx.dbAdmin
          .select({ shiftDate: shifts.shiftDate })
          .from(shifts)
          .where(and(eq(shifts.id, input.shiftId), eq(shifts.orgId, ctx.orgId)))
          .limit(1);

        const currentYear = new Date().getFullYear();
        const [campYear] = await ctx.dbAdmin
          .select({ arrivalDate: memberCampYears.arrivalDate, departureDate: memberCampYears.departureDate })
          .from(memberCampYears)
          .where(
            and(
              eq(memberCampYears.userId, input.userId),
              eq(memberCampYears.year, currentYear),
              eq(memberCampYears.orgId, ctx.orgId),
            ),
          )
          .limit(1);

        if (shift && campYear) {
          const validation = validateShiftAssignment(shift.shiftDate, {
            arrival_date: campYear.arrivalDate,
            departure_date: campYear.departureDate,
          });

          if (!validation.valid) {
            return {
              conflictType: "availability" as const,
              error: validation.error ?? "Member unavailable for this shift date",
            };
          }
        }
      }

      await ctx.dbAdmin.insert(shiftSignups).values({
        shiftId: input.shiftId,
        userId: input.userId,
        signedUpByUserId: input.adminUserId,
        status: "confirmed",
        forceAssigned: input.forceAssign ?? false,
        orgId: ctx.orgId,
      });

      skippedSideEffectOnFrozenTrpc("shift-assignment-push");
    }),

  /** Port from src/app/(app)/(portal)/admin/shifts/actions.ts — assignShelterToShift */
  assignShelterToShift: adminProcedure
    .input(
      z.object({
        shiftId: z.string(),
        shelterId: z.string(),
        adminUserId: z.string(),
        forceAssign: z.boolean().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const currentYear = new Date().getFullYear();

      // Get shelter occupants with their profile status
      const assignments = await ctx.dbAdmin
        .select({
          userId: shelterAssignments.userId,
          profileId: profiles.id,
          profileStatus: profiles.status,
        })
        .from(shelterAssignments)
        .innerJoin(profiles, eq(profiles.id, shelterAssignments.userId))
        .where(and(eq(shelterAssignments.shelterId, input.shelterId), eq(shelterAssignments.orgId, ctx.orgId)));

      const activeOccupants = assignments.filter((a) => a.profileStatus === "active");

      if (activeOccupants.length === 0) {
        throw new ConflictError("No active members in this shelter");
      }

      // Get shift date for validation
      const [shift] = await ctx.dbAdmin
        .select({ shiftDate: shifts.shiftDate })
        .from(shifts)
        .where(and(eq(shifts.id, input.shiftId), eq(shifts.orgId, ctx.orgId)))
        .limit(1);

      if (!shift) throw new NotFoundError("Shift");

      // Fetch travel dates from member_camp_years for all occupants
      const occupantUserIds = activeOccupants.map((a) => a.userId);
      const campYears = await ctx.dbAdmin
        .select({
          userId: memberCampYears.userId,
          arrivalDate: memberCampYears.arrivalDate,
          departureDate: memberCampYears.departureDate,
        })
        .from(memberCampYears)
        .where(
          and(
            eq(memberCampYears.year, currentYear),
            eq(memberCampYears.orgId, ctx.orgId),
            inArray(memberCampYears.userId, occupantUserIds),
          ),
        );

      const campYearMap = new Map(
        campYears.map((cy) => [cy.userId, { arrival_date: cy.arrivalDate, departure_date: cy.departureDate }]),
      );

      // Validate all occupants if not force-assigning
      if (!input.forceAssign) {
        const unavailable: string[] = [];
        for (const a of activeOccupants) {
          const dates = campYearMap.get(a.userId);
          const validation = validateShiftAssignment(shift.shiftDate, {
            arrival_date: dates?.arrival_date ?? null,
            departure_date: dates?.departure_date ?? null,
          });
          if (!validation.valid) {
            unavailable.push(a.profileId);
          }
        }
        if (unavailable.length > 0) {
          return {
            conflictType: "shelter_availability" as const,
            unavailableCount: unavailable.length,
            totalCount: activeOccupants.length,
          };
        }
      }

      // Assign each occupant (skip if already assigned)
      let assignedCount = 0;
      let skippedCount = 0;

      for (const a of activeOccupants) {
        const userId = a.userId;

        // Check if already assigned to this shift
        const [existing] = await ctx.dbAdmin
          .select({ id: shiftSignups.id })
          .from(shiftSignups)
          .where(
            and(
              eq(shiftSignups.shiftId, input.shiftId),
              eq(shiftSignups.userId, userId),
              eq(shiftSignups.orgId, ctx.orgId),
            ),
          )
          .limit(1);

        if (existing) {
          skippedCount++;
          continue;
        }

        await ctx.dbAdmin.insert(shiftSignups).values({
          shiftId: input.shiftId,
          userId,
          signedUpByUserId: input.adminUserId,
          status: "confirmed",
          forceAssigned: input.forceAssign ?? false,
          orgId: ctx.orgId,
        });

        assignedCount++;
        skippedSideEffectOnFrozenTrpc("shift-assignment-push");
      }

      return { assignedCount, skippedCount };
    }),

  /** Port from src/app/(app)/(portal)/admin/shifts/actions.ts — removeShiftSignup */
  removeShiftSignup: adminProcedure.input(z.object({ signupId: z.string() })).mutation(async ({ input, ctx }) => {
    await ctx.dbAdmin
      .delete(shiftSignups)
      .where(and(eq(shiftSignups.id, input.signupId), eq(shiftSignups.orgId, ctx.orgId)));
  }),

  /** Port from src/app/(app)/(portal)/admin/shifts/actions.ts — updateSignupRole */
  updateSignupRole: adminProcedure
    .input(z.object({ signupId: z.string(), role: shiftRoleSchema }))
    .mutation(async ({ input, ctx }) => {
      await ctx.dbAdmin
        .update(shiftSignups)
        .set({ role: input.role })
        .where(and(eq(shiftSignups.id, input.signupId), eq(shiftSignups.orgId, ctx.orgId)));
    }),

  // ---------------------------------------------------------------------------
  // Bulk operations
  // ---------------------------------------------------------------------------

  /** Port from src/app/(app)/(portal)/admin/shifts/actions.ts — clearShiftsForDate */
  clearShiftsForDate: adminProcedure.input(z.object({ date: z.string() })).mutation(async ({ input, ctx }) => {
    const year = new Date().getFullYear();

    // Get all shifts on this date
    const dateShifts = await ctx.dbAdmin
      .select({ id: shifts.id })
      .from(shifts)
      .where(and(eq(shifts.shiftDate, input.date), eq(shifts.year, year), eq(shifts.orgId, ctx.orgId)));

    if (dateShifts.length === 0) {
      return { deletedCount: 0 };
    }

    // Delete signups and shifts for each shift on this date
    let deletedCount = 0;
    for (const shift of dateShifts) {
      await ctx.dbAdmin
        .delete(shiftSignups)
        .where(and(eq(shiftSignups.shiftId, shift.id), eq(shiftSignups.orgId, ctx.orgId)));

      await ctx.dbAdmin.delete(shifts).where(and(eq(shifts.id, shift.id), eq(shifts.orgId, ctx.orgId)));

      deletedCount++;
    }

    return { deletedCount };
  }),

  /** Port from src/app/(app)/(portal)/admin/shifts/actions.ts — copyShiftDay */
  copyShiftDay: adminProcedure
    .input(z.object({ sourceDate: z.string(), targetDate: z.string() }))
    .mutation(async ({ input, ctx }) => {
      const year = new Date().getFullYear();

      // Get all shifts from source date
      const sourceShifts = await ctx.dbAdmin
        .select({
          shiftTypeId: shifts.shiftTypeId,
          startTime: shifts.startTime,
          endTime: shifts.endTime,
          maxSlots: shifts.maxSlots,
          notes: shifts.notes,
        })
        .from(shifts)
        .where(and(eq(shifts.shiftDate, input.sourceDate), eq(shifts.year, year), eq(shifts.orgId, ctx.orgId)));

      if (sourceShifts.length === 0) {
        throw new ValidationError("No shifts found on source date");
      }

      // Create copies on target date
      const newShifts = sourceShifts.map((s) => ({
        shiftTypeId: s.shiftTypeId,
        shiftDate: input.targetDate,
        startTime: s.startTime,
        endTime: s.endTime,
        maxSlots: s.maxSlots,
        notes: s.notes,
        year,
        orgId: ctx.orgId,
      }));

      await ctx.dbAdmin.insert(shifts).values(newShifts);

      return { copiedCount: newShifts.length };
    }),

  /** Port from src/app/(app)/(portal)/admin/shifts/actions.ts — publishShiftAssignments */
  publishShiftAssignments: adminProcedure.mutation(async ({ ctx }) => {
    const year = new Date().getFullYear();

    // Get all shifts with confirmed signups and member details
    const rows = await ctx.dbAdmin
      .select({
        shiftId: shifts.id,
        shiftDate: shifts.shiftDate,
        startTime: shifts.startTime,
        endTime: shifts.endTime,
        shiftTypeName: shiftTypes.name,
        signupUserId: shiftSignups.userId,
        signupStatus: shiftSignups.status,
        signupRole: shiftSignups.role,
        profileName: profiles.name,
        profileEmail: profiles.email,
      })
      .from(shifts)
      .innerJoin(shiftTypes, eq(shiftTypes.id, shifts.shiftTypeId))
      .innerJoin(shiftSignups, eq(shiftSignups.shiftId, shifts.id))
      .innerJoin(profiles, eq(profiles.id, shiftSignups.userId))
      .where(and(eq(shifts.year, year), eq(shifts.orgId, ctx.orgId)));

    if (rows.length === 0) {
      throw new ValidationError("No confirmed shift assignments to notify");
    }

    // Group shifts by member to count unique members
    const memberSet = new Set<string>();
    for (const row of rows) {
      if (row.signupStatus === "confirmed" && row.profileEmail) {
        memberSet.add(row.signupUserId);
      }
    }

    if (memberSet.size === 0) {
      throw new ValidationError("No confirmed shift assignments to notify");
    }

    // Mark shifts as published
    await ctx.dbAdmin
      .update(shifts)
      .set({ isPublished: true })
      .where(and(eq(shifts.year, year), eq(shifts.orgId, ctx.orgId)));

    skippedSideEffectOnFrozenTrpc("shift-broadcast-push");
    skippedSideEffectOnFrozenTrpc("shift-email-notifications");
    return {
      notificationsSent: 0,
      notificationsFailed: 0,
      totalMembers: memberSet.size,
    };
  }),

  // Availability + roster queries — extracted to ./shift-availability (PLA-916)
  ...shiftAvailabilityProcedures,
});
