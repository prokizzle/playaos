import { validateShiftAssignment } from "@playa-os/shared/shifts";
import { and, eq, inArray, not, sql } from "drizzle-orm";
import { z } from "zod";

// Import schema tables from packages/db via relative path
// (services/api does not yet declare @playa-os/db as a workspace dependency)
import {
  memberCampYears,
  organizations,
  profiles,
  shelterAssignments,
  shelters,
  shiftSignups,
  shifts,
  shiftTypes,
} from "../../../../../packages/db/src/schema/schema";
import { getMemberShiftQuotaStatus } from "../../../../../packages/portal-data/src/shifts/utils";
import { ConflictError, NotFoundError, ValidationError } from "../../lib/errors";
import { adminProcedure, router } from "../trpc";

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

      // TODO: Send push notification for shift assignment (external service)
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
        // TODO: Send push notification for shift assignment (external service)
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

    // TODO: Send push notifications to members (external service)
    // TODO: Email notifications are handled by a third-party service

    return {
      notificationsSent: 0,
      notificationsFailed: 0,
      totalMembers: memberSet.size,
    };
  }),

  // ---------------------------------------------------------------------------
  // Queries
  // ---------------------------------------------------------------------------

  /** Port from src/app/(app)/(portal)/admin/shifts/actions.ts — getAvailableMembersForShift */
  getAvailableMembersForShift: adminProcedure
    .input(z.object({ shiftDate: z.string() }))
    .query(async ({ input, ctx }) => {
      const currentYear = new Date().getFullYear();

      // Get all active members with dietary restrictions and shift capabilities
      const members = await ctx.dbAdmin
        .select({
          id: profiles.id,
          name: profiles.name,
          email: profiles.email,
          dietaryRestrictions: profiles.dietaryRestrictions,
          shiftCapabilities: profiles.shiftCapabilities,
        })
        .from(profiles)
        .where(
          and(
            eq(profiles.orgId, ctx.orgId),
            eq(profiles.status, "active"),
            inArray(profiles.role, ["member", "admin", "super_admin"]),
          ),
        );

      // Fetch travel dates from member_camp_years for the current year
      const memberIds = members.map((m) => m.id);
      const campYears =
        memberIds.length > 0
          ? await ctx.dbAdmin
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
                  inArray(memberCampYears.userId, memberIds),
                ),
              )
          : [];

      const campYearMap = new Map(
        campYears.map((cy) => [cy.userId, { arrival_date: cy.arrivalDate, departure_date: cy.departureDate }]),
      );

      // Filter members who are present on the shift date
      const availableMembers = members
        .map((member) => {
          const dates = campYearMap.get(member.id);
          return {
            id: member.id,
            name: member.name ?? "Unknown",
            email: member.email,
            dietary_restrictions: member.dietaryRestrictions,
            shift_capabilities: member.shiftCapabilities,
            arrival_date: dates?.arrival_date ?? null,
            departure_date: dates?.departure_date ?? null,
          };
        })
        .filter((member) => {
          const validation = validateShiftAssignment(input.shiftDate, {
            arrival_date: member.arrival_date,
            departure_date: member.departure_date,
          });
          return validation.valid;
        });

      return { members: availableMembers };
    }),

  /** Port from src/app/(app)/(portal)/admin/shifts/actions.ts — getAvailableSheltersForShift */
  getAvailableSheltersForShift: adminProcedure
    .input(z.object({ shiftDate: z.string() }))
    .query(async ({ input, ctx }) => {
      const year = new Date().getFullYear();

      // Get shelters with occupants for the current year
      const shelterRows = await ctx.dbAdmin
        .select({
          shelterId: shelters.id,
          shelterName: shelters.name,
          shelterType: shelters.shelterType,
          assignmentUserId: shelterAssignments.userId,
          profileId: profiles.id,
          profileName: profiles.name,
          profileStatus: profiles.status,
        })
        .from(shelters)
        .leftJoin(shelterAssignments, eq(shelterAssignments.shelterId, shelters.id))
        .leftJoin(profiles, eq(profiles.id, shelterAssignments.userId))
        .where(and(eq(shelters.year, year), eq(shelters.orgId, ctx.orgId)))
        .orderBy(shelters.name);

      // Collect all user IDs from shelter assignments to fetch travel dates
      const allUserIds: string[] = [];
      for (const row of shelterRows) {
        if (row.assignmentUserId) allUserIds.push(row.assignmentUserId);
      }

      // Fetch travel dates from member_camp_years for all occupants
      const campYears =
        allUserIds.length > 0
          ? await ctx.dbAdmin
              .select({
                userId: memberCampYears.userId,
                arrivalDate: memberCampYears.arrivalDate,
                departureDate: memberCampYears.departureDate,
              })
              .from(memberCampYears)
              .where(
                and(
                  eq(memberCampYears.year, year),
                  eq(memberCampYears.orgId, ctx.orgId),
                  inArray(memberCampYears.userId, allUserIds),
                ),
              )
          : [];

      const campYearMap = new Map(
        campYears.map((cy) => [cy.userId, { arrival_date: cy.arrivalDate, departure_date: cy.departureDate }]),
      );

      // Group rows by shelter
      const shelterMap = new Map<
        string,
        {
          name: string;
          shelterType: string;
          members: Array<{ id: string; name: string; available: boolean; reason?: string }>;
        }
      >();

      for (const row of shelterRows) {
        if (!row.assignmentUserId || !row.profileId || row.profileStatus !== "active") continue;

        let entry = shelterMap.get(row.shelterId);
        if (!entry) {
          entry = {
            name: row.shelterName || "Unnamed Shelter",
            shelterType: row.shelterType,
            members: [],
          };
          shelterMap.set(row.shelterId, entry);
        }

        const dates = campYearMap.get(row.assignmentUserId);
        const validation = validateShiftAssignment(input.shiftDate, {
          arrival_date: dates?.arrival_date ?? null,
          departure_date: dates?.departure_date ?? null,
        });

        entry.members.push({
          id: row.profileId,
          name: row.profileName || "Unknown",
          available: validation.valid,
          reason: validation.valid ? undefined : (validation as { valid: false; error: string }).error,
        });
      }

      const result = [...shelterMap.entries()]
        .filter(([, s]) => s.members.length > 0)
        .map(([id, s]) => ({
          id,
          name: s.name,
          shelter_type: s.shelterType,
          members: s.members,
          allAvailable: s.members.length > 0 && s.members.every((m) => m.available),
          availableCount: s.members.filter((m) => m.available).length,
        }));

      return { shelters: result };
    }),

  /** Port from src/app/(app)/(portal)/admin/shifts/actions.ts — getUnassignedMembers */
  getUnassignedMembers: adminProcedure.query(async ({ ctx }) => {
    const year = new Date().getFullYear();

    // Get all member IDs who have confirmed signups this year
    const signupRows = await ctx.dbAdmin
      .select({ userId: shiftSignups.userId })
      .from(shiftSignups)
      .innerJoin(shifts, eq(shifts.id, shiftSignups.shiftId))
      .where(and(eq(shiftSignups.status, "confirmed"), eq(shifts.year, year), eq(shiftSignups.orgId, ctx.orgId)));

    const assignedUserIds = new Set(signupRows.map((s) => s.userId));

    // Get all active members
    const members = await ctx.dbAdmin
      .select({
        id: profiles.id,
        name: profiles.name,
        dietaryRestrictions: profiles.dietaryRestrictions,
        shiftCapabilities: profiles.shiftCapabilities,
      })
      .from(profiles)
      .where(
        and(
          eq(profiles.orgId, ctx.orgId),
          eq(profiles.status, "active"),
          inArray(profiles.role, ["member", "admin", "super_admin"]),
        ),
      );

    // Fetch travel dates from member_camp_years for the current year
    const memberIds = members.map((m) => m.id);
    const campYears =
      memberIds.length > 0
        ? await ctx.dbAdmin
            .select({
              userId: memberCampYears.userId,
              arrivalDate: memberCampYears.arrivalDate,
              departureDate: memberCampYears.departureDate,
            })
            .from(memberCampYears)
            .where(
              and(
                eq(memberCampYears.year, year),
                eq(memberCampYears.orgId, ctx.orgId),
                inArray(memberCampYears.userId, memberIds),
              ),
            )
        : [];

    const campYearMap = new Map(
      campYears.map((cy) => [cy.userId, { arrival_date: cy.arrivalDate, departure_date: cy.departureDate }]),
    );

    // Filter to only unassigned members
    const unassignedMembers = members
      .filter((m) => !assignedUserIds.has(m.id))
      .map((m) => {
        const dates = campYearMap.get(m.id);
        return {
          id: m.id,
          name: m.name,
          dietary_restrictions: m.dietaryRestrictions,
          shift_capabilities: m.shiftCapabilities,
          arrival_date: dates?.arrival_date ?? null,
          departure_date: dates?.departure_date ?? null,
        };
      });

    return { members: unassignedMembers };
  }),

  /** Port from src/app/(app)/(portal)/admin/shifts/actions.ts — getShelterMatesForShift */
  getShelterMatesForShift: adminProcedure.input(z.object({ shiftId: z.string() })).query(async ({ input, ctx }) => {
    // Get users already signed up for this shift
    const existingSignups = await ctx.dbAdmin
      .select({ userId: shiftSignups.userId })
      .from(shiftSignups)
      .where(
        and(
          eq(shiftSignups.shiftId, input.shiftId),
          eq(shiftSignups.orgId, ctx.orgId),
          inArray(shiftSignups.status, ["signed_up", "confirmed"]),
        ),
      );

    if (existingSignups.length === 0) {
      return { shelterMates: [], signedUpUserIds: [] };
    }

    const signedUpUserIds = existingSignups.map((s) => s.userId);

    // Get shelters for signed-up users
    const signedUpShelters = await ctx.dbAdmin
      .select({ shelterId: shelterAssignments.shelterId })
      .from(shelterAssignments)
      .where(and(eq(shelterAssignments.orgId, ctx.orgId), inArray(shelterAssignments.userId, signedUpUserIds)));

    if (signedUpShelters.length === 0) {
      return { shelterMates: [], signedUpUserIds };
    }

    const shelterIds = [...new Set(signedUpShelters.map((s) => s.shelterId))];

    // Get all other members in those same shelters
    const shelterMateRows = await ctx.dbAdmin
      .select({
        userId: shelterAssignments.userId,
        shelterId: shelterAssignments.shelterId,
        shelterName: shelters.name,
        profileId: profiles.id,
        profileName: profiles.name,
        profileEmail: profiles.email,
        profileStatus: profiles.status,
      })
      .from(shelterAssignments)
      .innerJoin(shelters, eq(shelters.id, shelterAssignments.shelterId))
      .innerJoin(profiles, eq(profiles.id, shelterAssignments.userId))
      .where(
        and(
          eq(shelterAssignments.orgId, ctx.orgId),
          inArray(shelterAssignments.shelterId, shelterIds),
          not(inArray(shelterAssignments.userId, signedUpUserIds)),
        ),
      );

    const result: Array<{
      user_id: string;
      profile: { id: string; name: string; email: string; status: string } | null;
      shelter_name: string;
    }> = [];

    for (const sm of shelterMateRows) {
      if (sm.profileStatus === "active") {
        result.push({
          user_id: sm.userId,
          profile: {
            id: sm.profileId,
            name: sm.profileName || "Unknown",
            email: sm.profileEmail,
            status: sm.profileStatus,
          },
          shelter_name: sm.shelterName || "Unknown",
        });
      }
    }

    return { shelterMates: result, signedUpUserIds };
  }),

  /** Port from src/app/(app)/(portal)/admin/shifts/actions.ts — fetchRosterWithQuotas */
  fetchRosterWithQuotas: adminProcedure.query(async ({ ctx }) => {
    const year = new Date().getFullYear();

    // Fetch active members
    const members = await ctx.dbAdmin
      .select({
        id: profiles.id,
        name: profiles.name,
      })
      .from(profiles)
      .where(
        and(
          eq(profiles.orgId, ctx.orgId),
          eq(profiles.status, "active"),
          inArray(profiles.role, ["member", "admin", "super_admin"]),
        ),
      );

    const memberIds = members.map((m) => m.id);
    if (memberIds.length === 0) return { roster: [] };

    // Fetch shelter assignments for members
    const shelterAssignmentRows = await ctx.dbAdmin
      .select({
        userId: shelterAssignments.userId,
        shelterId: shelters.id,
        shelterName: shelters.name,
      })
      .from(shelterAssignments)
      .innerJoin(shelters, eq(shelters.id, shelterAssignments.shelterId))
      .where(and(eq(shelterAssignments.orgId, ctx.orgId), inArray(shelterAssignments.userId, memberIds)));

    const memberShelterMap = new Map(
      shelterAssignmentRows.map((sa) => [sa.userId, { shelterId: sa.shelterId, shelterName: sa.shelterName }]),
    );

    // Fetch confirmed shift signups for this year with shift type info
    const signupRows = await ctx.dbAdmin
      .select({
        userId: shiftSignups.userId,
        status: shiftSignups.status,
        shiftYear: shifts.year,
        shiftTypeName: shiftTypes.name,
      })
      .from(shiftSignups)
      .innerJoin(shifts, eq(shifts.id, shiftSignups.shiftId))
      .innerJoin(shiftTypes, eq(shiftTypes.id, shifts.shiftTypeId))
      .where(
        and(
          eq(shiftSignups.orgId, ctx.orgId),
          eq(shiftSignups.status, "confirmed"),
          eq(shifts.year, year),
          inArray(shiftSignups.userId, memberIds),
        ),
      );

    // Group signups by member
    const memberSignupsMap = new Map<string, Array<{ shift_type_name: string; status: string }>>();
    for (const row of signupRows) {
      const existing = memberSignupsMap.get(row.userId) || [];
      existing.push({
        shift_type_name: row.shiftTypeName || "",
        status: row.status || "confirmed",
      });
      memberSignupsMap.set(row.userId, existing);
    }

    // Fetch travel dates from member_camp_years for all members
    const campYears = await ctx.dbAdmin
      .select({
        userId: memberCampYears.userId,
        arrivalDate: memberCampYears.arrivalDate,
        departureDate: memberCampYears.departureDate,
      })
      .from(memberCampYears)
      .where(
        and(
          eq(memberCampYears.year, year),
          eq(memberCampYears.orgId, ctx.orgId),
          inArray(memberCampYears.userId, memberIds),
        ),
      );

    const campYearMap = new Map(
      campYears.map((cy) => [cy.userId, { arrival_date: cy.arrivalDate, departure_date: cy.departureDate }]),
    );

    const org = await ctx.dbAdmin.query.organizations.findFirst({
      where: eq(organizations.id, ctx.orgId),
      columns: { minMemberShifts: true },
    });
    const minRequired = org?.minMemberShifts ?? 0;

    // Build shelter -> member hierarchy
    const shelterGroupMap = new Map<
      string | null,
      {
        shelterName: string | null;
        members: Array<{
          id: string;
          name: string;
          arrival_date: string | null;
          departure_date: string | null;
          quota: ReturnType<typeof getMemberShiftQuotaStatus>;
        }>;
      }
    >();

    for (const member of members) {
      const shelterInfo = memberShelterMap.get(member.id);
      const shelterId = shelterInfo?.shelterId ?? null;
      const shelterName = shelterInfo?.shelterName ?? null;

      const yearSignups = (memberSignupsMap.get(member.id) || []).map((s) => ({
        shift_type_name: s.shift_type_name,
        status: "confirmed",
      }));

      const quota = getMemberShiftQuotaStatus(yearSignups, minRequired);
      const dates = campYearMap.get(member.id);

      const rosterMember = {
        id: member.id,
        name: member.name || "Unknown",
        arrival_date: dates?.arrival_date ?? null,
        departure_date: dates?.departure_date ?? null,
        quota,
      };

      let shelterEntry = shelterGroupMap.get(shelterId);
      if (!shelterEntry) {
        shelterEntry = { shelterName, members: [] };
        shelterGroupMap.set(shelterId, shelterEntry);
      }
      shelterEntry.members.push(rosterMember);
    }

    // Convert map to sorted array, named shelters first, null last
    const roster = [...shelterGroupMap.entries()]
      .sort((a, b) => {
        if (a[0] === null) return 1;
        if (b[0] === null) return -1;
        return (a[1].shelterName || "").localeCompare(b[1].shelterName || "");
      })
      .map(([sId, s]) => ({
        shelterId: sId,
        shelterName: s.shelterName,
        members: s.members.sort((a, b) => a.name.localeCompare(b.name)),
      }));

    return { roster };
  }),
});
