import { TRPCError } from "@trpc/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import {
  memberCampYears,
  profiles,
  shelterAssignments,
  shelters,
} from "../../../../../packages/db/src/schema/schema.js";
import { ConflictError, NotFoundError, ValidationError } from "../../lib/errors.js";
import { protectedProcedure, router } from "../trpc.js";

// ── Camp year helper (same as profiles router) ──

async function upsertCampYear(
  db: ReturnType<typeof import("../../lib/db.js").getDb>,
  userId: string,
  year: number,
  orgId: string,
  fields: Record<string, unknown> = {},
) {
  const values = {
    userId,
    year,
    orgId,
    ...fields,
    updatedAt: new Date().toISOString(),
  };

  return db
    .insert(memberCampYears)
    .values(values as typeof memberCampYears.$inferInsert)
    .onConflictDoUpdate({
      target: [memberCampYears.userId, memberCampYears.year],
      set: { ...fields, updatedAt: new Date().toISOString() } as Partial<typeof memberCampYears.$inferInsert>,
    });
}

// ── Valid attendance responses ──

const VALID_ATTENDANCE_RESPONSES = ["attending", "not_attending", "undecided"] as const;

function assertValidAttendanceResponse(response: string): void {
  if (!(VALID_ATTENDANCE_RESPONSES as readonly string[]).includes(response)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `Invalid attendance response: ${response}. Valid: [${VALID_ATTENDANCE_RESPONSES.join(", ")}]`,
    });
  }
}

/**
 * Onboarding router — member onboarding wizard steps (profile, attendance, shelter, password).
 *
 * Source: src/app/(app)/(portal)/member/onboarding/actions.ts
 */
export const onboardingRouter = router({
  /** Update required profile fields during onboarding. */
  updateRequiredFields: protectedProcedure
    .input(
      z.object({
        firstName: z.string(),
        lastName: z.string(),
        phone: z.string(),
        emergencyContactName: z.string(),
        emergencyContactPhone: z.string(),
        dietaryRestrictions: z.array(z.string()),
        tshirtSize: z.string(),
        transportMode: z.string(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const userId = ctx.profileId;
      if (!userId) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
      }

      const currentYear = new Date().getFullYear();

      await Promise.all([
        ctx.db
          .update(profiles)
          .set({
            firstName: input.firstName,
            lastName: input.lastName,
            phone: input.phone,
            emergencyContactName: input.emergencyContactName,
            emergencyContactPhone: input.emergencyContactPhone,
            dietaryRestrictions: input.dietaryRestrictions,
            tshirtSize: input.tshirtSize,
          })
          .where(and(eq(profiles.id, userId), eq(profiles.orgId, ctx.orgId))),
        upsertCampYear(ctx.db, userId, currentYear, ctx.orgId, {
          transportMode: input.transportMode === "unsure" ? null : input.transportMode || null,
        }),
      ]);
    }),

  /** Set attendance response for the current year. */
  setAttendanceResponse: protectedProcedure
    .input(z.object({ response: z.string() }))
    .mutation(async ({ input, ctx }) => {
      assertValidAttendanceResponse(input.response);

      const userId = ctx.profileId;
      if (!userId) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
      }

      const currentYear = new Date().getFullYear();

      await upsertCampYear(ctx.db, userId, currentYear, ctx.orgId, {
        attendanceResponse: input.response,
      });
    }),

  /** Set password and mark onboarding password step as done. */
  setPasswordAndMarkDone: protectedProcedure
    .input(z.object({ password: z.string().min(8) }))
    .mutation(async ({ input, ctx }) => {
      const userId = ctx.profileId;
      if (!userId) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
      }

      // TODO: Wire up Cognito/auth service password update.
      // The Next.js app uses Clerk: `clerk.users.updateUser(clerkUserId, { password })`.
      // In the API service, this will call the auth provider (Cognito) directly.

      await ctx.db
        .update(profiles)
        .set({ onboardingPasswordDone: true })
        .where(and(eq(profiles.id, userId), eq(profiles.orgId, ctx.orgId)));
    }),

  /** Skip the password gate (for SSO users). */
  skipPasswordGate: protectedProcedure.mutation(async ({ ctx }) => {
    const userId = ctx.profileId;
    if (!userId) {
      throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
    }

    await ctx.db
      .update(profiles)
      .set({ onboardingPasswordDone: true })
      .where(and(eq(profiles.id, userId), eq(profiles.orgId, ctx.orgId)));
  }),

  /** Create a tent/non-RV shelter and mark the shelter wizard as done. */
  createShelterAndMarkWizardDone: protectedProcedure
    .input(
      z.object({
        shelterType: z.string(),
        name: z.string(),
        maxOccupants: z.number(),
        shelterDescription: z.string().nullable().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const userId = ctx.profileId;
      if (!userId) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
      }

      const currentYear = new Date().getFullYear();

      // Validate non-RV type
      const rvTypes = ["rv", "trailer"];
      if (rvTypes.includes(input.shelterType)) {
        throw new ValidationError("Use the RV path for RV/trailer shelters");
      }

      if (input.maxOccupants < 1) {
        throw new ValidationError("Max occupants must be at least 1");
      }

      // Check for existing shelter
      const [existingShelter] = await ctx.db
        .select({ id: shelters.id })
        .from(shelters)
        .where(and(eq(shelters.ownerUserId, userId), eq(shelters.year, currentYear), eq(shelters.orgId, ctx.orgId)))
        .limit(1);

      if (existingShelter) {
        throw new ConflictError("You already have a shelter registered for this year");
      }

      // Create shelter + assignment in sequence (no tx helper on ctx.db)
      const [shelter] = await ctx.db
        .insert(shelters)
        .values({
          ownerUserId: userId,
          name: input.name || null,
          shelterType: input.shelterType,
          maxOccupants: input.maxOccupants,
          year: currentYear,
          orgId: ctx.orgId,
          shelterDescription: input.shelterDescription || null,
        })
        .returning();

      if (!shelter) {
        throw new NotFoundError("Shelter");
      }

      await ctx.db.insert(shelterAssignments).values({
        shelterId: shelter.id,
        userId,
        isOwner: true,
        status: "confirmed",
        orgId: ctx.orgId,
      });

      await upsertCampYear(ctx.db, userId, currentYear, ctx.orgId, { shelterWizardDone: true });
    }),

  /** Create an RV/trailer shelter and mark the shelter wizard as done. */
  createRvShelterAndMarkWizardDone: protectedProcedure
    .input(
      z.object({
        shelterType: z.enum(["rv", "trailer"]),
        name: z.string(),
        rvLengthFt: z.number().nullable(),
        rvAmperage: z.number(),
        maxOccupants: z.number(),
        rvDuesPayerUserId: z.string().nullable(),
        mateUserIds: z.array(z.string()),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const userId = ctx.profileId;
      if (!userId) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
      }

      const currentYear = new Date().getFullYear();

      if (input.maxOccupants < 1) {
        throw new ValidationError("Max occupants must be at least 1");
      }

      // Enforce capacity: owner + unique additional members must fit
      const additionalUserIds = new Set<string>(input.mateUserIds);
      if (input.rvDuesPayerUserId && input.rvDuesPayerUserId !== userId) {
        additionalUserIds.add(input.rvDuesPayerUserId);
      }
      const totalOccupants = 1 + additionalUserIds.size;
      if (totalOccupants > input.maxOccupants) {
        throw new ValidationError(`Too many occupants (${totalOccupants}) for max capacity of ${input.maxOccupants}`);
      }

      // Check for existing shelter
      const [existingShelter] = await ctx.db
        .select({ id: shelters.id })
        .from(shelters)
        .where(and(eq(shelters.ownerUserId, userId), eq(shelters.year, currentYear), eq(shelters.orgId, ctx.orgId)))
        .limit(1);

      if (existingShelter) {
        throw new ConflictError("You already have a shelter registered for this year");
      }

      // Create shelter
      const [shelter] = await ctx.db
        .insert(shelters)
        .values({
          ownerUserId: userId,
          name: input.name || null,
          shelterType: input.shelterType,
          rvLengthFt: input.rvLengthFt,
          rvAmperage: input.rvAmperage,
          maxOccupants: input.maxOccupants,
          year: currentYear,
          orgId: ctx.orgId,
          rvDuesPayerUserId: input.rvDuesPayerUserId,
        })
        .returning();

      if (!shelter) {
        throw new NotFoundError("Shelter");
      }

      // Owner assignment
      await ctx.db.insert(shelterAssignments).values({
        shelterId: shelter.id,
        userId,
        isOwner: true,
        status: "confirmed",
        orgId: ctx.orgId,
      });

      // Insert confirmed assignments for dues payer (if different) + mates
      for (const mateId of additionalUserIds) {
        await ctx.db.insert(shelterAssignments).values({
          shelterId: shelter.id,
          userId: mateId,
          isOwner: false,
          status: "confirmed",
          orgId: ctx.orgId,
        });
      }

      // TODO: Calculate and assign RV placement fees.
      // The Next.js app uses `calculateMemberFees()` + `updateMemberFees()` from `@/lib/services/fee-calculator`.
      // In the API service, this fee logic should be called here once migrated.

      await upsertCampYear(ctx.db, userId, currentYear, ctx.orgId, { shelterWizardDone: true });
    }),

  /** Mark shelter wizard as done without creating a shelter. */
  markShelterWizardDone: protectedProcedure.mutation(async ({ ctx }) => {
    const userId = ctx.profileId;
    if (!userId) {
      throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
    }

    const currentYear = new Date().getFullYear();

    await upsertCampYear(ctx.db, userId, currentYear, ctx.orgId, { shelterWizardDone: true });
  }),
});
