import { TRPCError } from "@trpc/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { kitchenDailyNotes, menuIngredients, menuItems } from "../../../../../packages/db/src/schema/schema";
import { protectedProcedure, router } from "../trpc";

/**
 * Kitchen router — menu items, ingredients, daily notes, briefing, and smart shopping list.
 *
 * Sources:
 *   - src/app/(app)/(portal)/admin/kitchen/actions.ts
 *   - src/app/(app)/(portal)/admin/kitchen/briefing/actions.ts
 *   - src/app/(app)/(portal)/admin/inventory/smart-list/actions.ts
 */
export const kitchenRouter = router({
  // ---------------------------------------------------------------------------
  // From: src/app/(app)/(portal)/admin/kitchen/actions.ts
  // ---------------------------------------------------------------------------

  /** Create a new menu item. */
  createMenuItem: protectedProcedure
    .input(
      z.object({
        date: z.string(),
        mealType: z.string(),
        name: z.string(),
        description: z.string().optional(),
        isVegan: z.boolean().optional(),
        isVegetarian: z.boolean().optional(),
        isGlutenFree: z.boolean().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await ctx.dbAdmin.insert(menuItems).values({
        year: new Date().getFullYear(),
        date: input.date,
        mealType: input.mealType,
        name: input.name,
        description: input.description || null,
        isVegan: input.isVegan ?? false,
        isVegetarian: input.isVegetarian ?? false,
        isGlutenFree: input.isGlutenFree ?? false,
        createdBy: ctx.profileId,
        orgId: ctx.orgId,
      });
    }),

  /** Update an existing menu item. */
  updateMenuItem: protectedProcedure
    .input(
      z.object({
        itemId: z.string(),
        name: z.string(),
        description: z.string().optional(),
        isVegan: z.boolean().optional(),
        isVegetarian: z.boolean().optional(),
        isGlutenFree: z.boolean().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await ctx.dbAdmin
        .update(menuItems)
        .set({
          name: input.name,
          description: input.description || null,
          isVegan: input.isVegan ?? false,
          isVegetarian: input.isVegetarian ?? false,
          isGlutenFree: input.isGlutenFree ?? false,
          updatedAt: new Date().toISOString(),
        })
        .where(and(eq(menuItems.id, input.itemId), eq(menuItems.orgId, ctx.orgId)));
    }),

  /** Soft-delete a menu item (sets isActive = false). */
  deleteMenuItem: protectedProcedure.input(z.object({ itemId: z.string() })).mutation(async ({ input, ctx }) => {
    await ctx.dbAdmin
      .update(menuItems)
      .set({ isActive: false })
      .where(and(eq(menuItems.id, input.itemId), eq(menuItems.orgId, ctx.orgId)));
  }),

  /** Add an ingredient to a menu item. */
  addIngredient: protectedProcedure
    .input(
      z.object({
        menuItemId: z.string(),
        ingredient: z.string(),
        quantityPerPerson: z.number().nullable().optional(),
        unit: z.string().nullable().optional(),
        notes: z.string().nullable().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await ctx.dbAdmin.insert(menuIngredients).values({
        menuItemId: input.menuItemId,
        ingredient: input.ingredient,
        quantityPerPerson: input.quantityPerPerson != null ? String(input.quantityPerPerson) : null,
        unit: input.unit || null,
        notes: input.notes || null,
        orgId: ctx.orgId,
      });
    }),

  /** Remove an ingredient. */
  removeIngredient: protectedProcedure
    .input(z.object({ ingredientId: z.string() }))
    .mutation(async ({ input, ctx }) => {
      await ctx.dbAdmin
        .delete(menuIngredients)
        .where(and(eq(menuIngredients.id, input.ingredientId), eq(menuIngredients.orgId, ctx.orgId)));
    }),

  /** Update or create daily kitchen notes (headcount, dietary counts). */
  updateDailyNotes: protectedProcedure
    .input(
      z.object({
        date: z.string(),
        notes: z.string().optional(),
        headcountEstimate: z.number().nullable().optional(),
        veganCount: z.number().nullable().optional(),
        vegetarianCount: z.number().nullable().optional(),
        glutenFreeCount: z.number().nullable().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const year = new Date().getFullYear();

      await ctx.dbAdmin
        .insert(kitchenDailyNotes)
        .values({
          year,
          date: input.date,
          notes: input.notes || null,
          headcountEstimate: input.headcountEstimate ?? null,
          veganCount: input.veganCount ?? null,
          vegetarianCount: input.vegetarianCount ?? null,
          glutenFreeCount: input.glutenFreeCount ?? null,
          createdBy: ctx.profileId,
          updatedAt: new Date().toISOString(),
          orgId: ctx.orgId,
        })
        .onConflictDoUpdate({
          target: [kitchenDailyNotes.year, kitchenDailyNotes.date],
          set: {
            notes: input.notes || null,
            headcountEstimate: input.headcountEstimate ?? null,
            veganCount: input.veganCount ?? null,
            vegetarianCount: input.vegetarianCount ?? null,
            glutenFreeCount: input.glutenFreeCount ?? null,
            createdBy: ctx.profileId,
            updatedAt: new Date().toISOString(),
          },
        });
    }),

  // ---------------------------------------------------------------------------
  // From: src/app/(app)/(portal)/admin/kitchen/briefing/actions.ts
  // ---------------------------------------------------------------------------

  /** Generate AI kitchen briefing for a given date. */
  generateBriefing: protectedProcedure
    .input(
      z.object({
        date: z.string(),
        menuItems: z.array(
          z.object({
            mealType: z.string(),
            name: z.string(),
            description: z.string().nullable(),
          }),
        ),
        headcount: z.object({
          totalPresent: z.number(),
          vegans: z.number(),
          vegetarians: z.number(),
          glutenFree: z.number(),
          dairyFree: z.number(),
          nutAllergies: z.number(),
        }),
      }),
    )
    .mutation(async () => {
      // TODO: Wire up AI call (Bedrock/Anthropic) to generate kitchen briefing.
      // The Next.js app uses `generateKitchenBriefing()` from `@/lib/ai`.
      // In the API service, this will call AWS Bedrock or Anthropic API directly.
      throw new TRPCError({
        code: "NOT_IMPLEMENTED",
        message: "AI kitchen briefing generation pending Bedrock/Anthropic integration",
      });
    }),

  // ---------------------------------------------------------------------------
  // From: src/app/(app)/(portal)/admin/inventory/smart-list/actions.ts
  // ---------------------------------------------------------------------------

  /** Generate AI-optimized shopping list from inventory needs. */
  generateShoppingList: protectedProcedure
    .input(
      z.object({
        itemsToBuy: z.array(
          z.object({
            name: z.string(),
            category: z.string(),
            quantityNeeded: z.number(),
            quantityOnHand: z.number(),
            unitCost: z.number().nullable(),
            purchaseUrl: z.string().nullable(),
          }),
        ),
        budgetRemaining: z.number(),
      }),
    )
    .mutation(async () => {
      // TODO: Wire up AI call (Bedrock/Anthropic) to generate optimized shopping list.
      // The Next.js app uses `generateShoppingList()` from `@/lib/ai`.
      // In the API service, this will call AWS Bedrock or Anthropic API directly.
      throw new TRPCError({
        code: "NOT_IMPLEMENTED",
        message: "AI shopping list generation pending Bedrock/Anthropic integration",
      });
    }),
});
