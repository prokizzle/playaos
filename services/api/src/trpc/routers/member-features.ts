import { TRPCError } from "@trpc/server";
import { and, asc, eq, notInArray } from "drizzle-orm";
import { z } from "zod";

import {
  bikeInventory,
  bikeRentals,
  bikeTypes,
  campYears,
  documentSignatures,
  documents,
  memberChecklistProgress,
  memberCustomChecklistItems,
  memberCustomPackingItems,
  memberPackingItems,
  packingListCategories,
  packingListItems,
  playaResources,
} from "../../../../../packages/db/src/schema/schema";
import { ConflictError, NotFoundError } from "../../lib/errors";
import type { TRPCContext } from "../context";
import { protectedProcedure, router } from "../trpc";

/**
 * Resolve the org's active camp year, falling back to the current calendar year
 * when no camp year is marked active. Mirrors `getActiveCampYear` from
 * `@playa-os/portal-data/queries/active-year` — inlined here because `services/api`
 * does not (and should not) depend on the portal-data package (PLA-681).
 */
async function getActiveCampYear(db: TRPCContext["db"], orgId: string): Promise<number> {
  const active = await db.query.campYears.findFirst({
    columns: { year: true },
    where: and(eq(campYears.orgId, orgId), eq(campYears.status, "active")),
  });
  return active?.year ?? new Date().getFullYear();
}

/**
 * Member features router — checklist, packing, playa resources, bikes.
 *
 * Sources:
 *   - src/app/(app)/(portal)/member/checklist/actions.ts
 *   - src/app/(app)/(portal)/member/packing/actions.ts
 *   - src/app/(app)/(portal)/member/playa/actions.ts
 *   - src/app/(app)/(portal)/member/bikes/actions.ts
 *   - src/app/(app)/(portal)/admin/packing-list/actions.ts
 *   - src/app/(app)/(portal)/admin/bikes/actions.ts
 */

const BURNING_MAN_API_BASE = "https://api.burningman.org/api/v1";

export interface PlayaEvent {
  id: string;
  title: string;
  description: string | null;
  event_type: string | null;
  year: number;
  occurrence_set: Array<{ start_time: string; end_time: string }>;
  hosted_by_camp: string | null;
  located_at_art: string | null;
  url: string | null;
  contact: string | null;
}

export interface PlayaArt {
  id: string;
  name: string;
  artist: string | null;
  description: string | null;
  year: number;
  location: {
    hour: number | null;
    minute: number | null;
    distance: number | null;
    string: string | null;
  } | null;
  images: Array<{ thumbnail_url: string | null }>;
  url: string | null;
  contact: string | null;
}

// External-call timing threshold (ms). Calls slower than this emit a warn line
// even on success, so latency creep is visible before it becomes a user-facing
// timeout. Same shape as logging.ts SLOW_REQUEST_THRESHOLD_MS but tuned higher
// because external APIs are inherently slower than DB queries.
const BURNING_MAN_SLOW_THRESHOLD_MS = 2000;

async function fetchFromBurningManAPI<T>(endpoint: string): Promise<T | null> {
  const apiKey = process.env.BURNING_MAN_API_KEY;
  if (!apiKey) return null;

  const start = Date.now();
  try {
    const response = await fetch(`${BURNING_MAN_API_BASE}${endpoint}`, {
      headers: {
        Authorization: `apikey ${apiKey}`,
        Accept: "application/json",
      },
    });
    const duration_ms = Date.now() - start;

    if (!response.ok || duration_ms > BURNING_MAN_SLOW_THRESHOLD_MS) {
      // biome-ignore lint/suspicious/noConsole: structured external-http log
      console.warn(
        JSON.stringify({
          level: "warn",
          event: "external_http",
          timestamp: new Date().toISOString(),
          target: "burning_man_api",
          endpoint,
          status: response.status,
          duration_ms,
        }),
      );
    }

    if (!response.ok) return null;
    // Body parse can throw on malformed JSON / truncated streams — keep it
    // inside the same try so external_http_error fires uniformly for both
    // transport errors AND body errors. Awaiting here (instead of returning
    // the unsettled promise) is what brings the rejection into this catch.
    return (await response.json()) as T;
  } catch (err) {
    // biome-ignore lint/suspicious/noConsole: structured external-http error log
    console.error(
      JSON.stringify({
        level: "error",
        event: "external_http_error",
        timestamp: new Date().toISOString(),
        target: "burning_man_api",
        endpoint,
        duration_ms: Date.now() - start,
        message: err instanceof Error ? err.message : String(err),
      }),
    );
    return null;
  }
}

// Simple in-memory cache for Burning Man API calls
let eventsCache: { data: PlayaEvent[]; fetchedAt: number } | null = null;
let artCache: { data: PlayaArt[]; fetchedAt: number } | null = null;
const CACHE_TTL_MS = 3600 * 1000; // 1 hour

async function getCachedEvents(): Promise<PlayaEvent[]> {
  if (eventsCache && Date.now() - eventsCache.fetchedAt < CACHE_TTL_MS) {
    return eventsCache.data;
  }
  const year = new Date().getFullYear();
  const data = await fetchFromBurningManAPI<PlayaEvent[]>(`/events?year=${year}`);
  const events = data || [];
  eventsCache = { data: events, fetchedAt: Date.now() };
  return events;
}

async function getCachedArt(): Promise<PlayaArt[]> {
  if (artCache && Date.now() - artCache.fetchedAt < CACHE_TTL_MS) {
    return artCache.data;
  }
  const year = new Date().getFullYear();
  const data = await fetchFromBurningManAPI<PlayaArt[]>(`/art?year=${year}`);
  const art = data || [];
  artCache = { data: art, fetchedAt: Date.now() };
  return art;
}

export const memberFeaturesRouter = router({
  // ---------------------------------------------------------------------------
  // Checklist — src/app/(app)/(portal)/member/checklist/actions.ts
  // ---------------------------------------------------------------------------

  /** Toggle a standard checklist item's completion status. */
  toggleChecklistItem: protectedProcedure
    .input(z.object({ itemId: z.string(), completed: z.boolean() }))
    .mutation(async ({ input, ctx }) => {
      const userId = ctx.profileId;
      if (!userId) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
      }

      const year = await getActiveCampYear(ctx.db, ctx.orgId);

      await ctx.db
        .insert(memberChecklistProgress)
        .values({
          userId,
          itemId: input.itemId,
          completed: input.completed,
          year,
          updatedAt: new Date().toISOString(),
          orgId: ctx.orgId,
        })
        .onConflictDoUpdate({
          target: [memberChecklistProgress.userId, memberChecklistProgress.itemId, memberChecklistProgress.year],
          set: { completed: input.completed, updatedAt: new Date().toISOString() },
        });
    }),

  /** Add a custom checklist item. */
  addCustomChecklistItem: protectedProcedure
    .input(z.object({ name: z.string().min(1), categoryId: z.string() }))
    .mutation(async ({ input, ctx }) => {
      const userId = ctx.profileId;
      if (!userId) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
      }

      const year = await getActiveCampYear(ctx.db, ctx.orgId);

      await ctx.db.insert(memberCustomChecklistItems).values({
        userId,
        categoryId: input.categoryId,
        name: input.name.trim(),
        completed: false,
        year,
        orgId: ctx.orgId,
      });
    }),

  /** Delete a custom checklist item. */
  deleteCustomChecklistItem: protectedProcedure
    .input(z.object({ itemId: z.string() }))
    .mutation(async ({ input, ctx }) => {
      const userId = ctx.profileId;
      if (!userId) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
      }

      await ctx.db
        .delete(memberCustomChecklistItems)
        .where(
          and(
            eq(memberCustomChecklistItems.id, input.itemId),
            eq(memberCustomChecklistItems.userId, userId),
            eq(memberCustomChecklistItems.orgId, ctx.orgId),
          ),
        );
    }),

  /** Toggle a custom checklist item's completion status. */
  toggleCustomChecklistItem: protectedProcedure
    .input(z.object({ itemId: z.string(), completed: z.boolean() }))
    .mutation(async ({ input, ctx }) => {
      const userId = ctx.profileId;
      if (!userId) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
      }

      await ctx.db
        .update(memberCustomChecklistItems)
        .set({ completed: input.completed, updatedAt: new Date().toISOString() })
        .where(
          and(
            eq(memberCustomChecklistItems.id, input.itemId),
            eq(memberCustomChecklistItems.userId, userId),
            eq(memberCustomChecklistItems.orgId, ctx.orgId),
          ),
        );
    }),

  // ---------------------------------------------------------------------------
  // Packing — src/app/(app)/(portal)/member/packing/actions.ts
  // ---------------------------------------------------------------------------

  /** Update a packing item's status (standard or custom). */
  updatePackingItemStatus: protectedProcedure
    .input(
      z.object({
        itemId: z.string(),
        status: z.enum(["have", "need", "nope", "packed"]),
        isCustom: z.boolean().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const userId = ctx.profileId;
      if (!userId) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
      }

      const year = await getActiveCampYear(ctx.db, ctx.orgId);

      if (input.isCustom) {
        await ctx.db
          .update(memberCustomPackingItems)
          .set({ status: input.status, updatedAt: new Date().toISOString() })
          .where(
            and(
              eq(memberCustomPackingItems.id, input.itemId),
              eq(memberCustomPackingItems.userId, userId),
              eq(memberCustomPackingItems.orgId, ctx.orgId),
            ),
          );
      } else {
        await ctx.db
          .insert(memberPackingItems)
          .values({
            userId,
            itemId: input.itemId,
            status: input.status,
            year,
            updatedAt: new Date().toISOString(),
            orgId: ctx.orgId,
          })
          .onConflictDoUpdate({
            target: [memberPackingItems.userId, memberPackingItems.itemId, memberPackingItems.year],
            set: { status: input.status, updatedAt: new Date().toISOString() },
          });
      }
    }),

  /** Add a custom packing item. */
  addCustomPackingItem: protectedProcedure
    .input(
      z.object({
        name: z.string().min(1),
        categoryId: z.string(),
        notes: z.string().nullable().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const userId = ctx.profileId;
      if (!userId) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
      }

      const year = await getActiveCampYear(ctx.db, ctx.orgId);

      await ctx.db.insert(memberCustomPackingItems).values({
        userId,
        categoryId: input.categoryId,
        name: input.name.trim(),
        status: "need",
        notes: input.notes || null,
        year,
        orgId: ctx.orgId,
      });
    }),

  /** Delete a custom packing item. */
  deleteCustomPackingItem: protectedProcedure
    .input(z.object({ itemId: z.string() }))
    .mutation(async ({ input, ctx }) => {
      const userId = ctx.profileId;
      if (!userId) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
      }

      await ctx.db
        .delete(memberCustomPackingItems)
        .where(
          and(
            eq(memberCustomPackingItems.id, input.itemId),
            eq(memberCustomPackingItems.userId, userId),
            eq(memberCustomPackingItems.orgId, ctx.orgId),
          ),
        );
    }),

  // ---------------------------------------------------------------------------
  // Playa resources — src/app/(app)/(portal)/member/playa/actions.ts
  // ---------------------------------------------------------------------------

  /** Get playa resources, optionally filtered for first timers. */
  getPlayaResources: protectedProcedure.input(z.object({ isFirstTimer: z.boolean() })).query(async ({ input, ctx }) => {
    const conditions = input.isFirstTimer
      ? eq(playaResources.orgId, ctx.orgId)
      : and(eq(playaResources.orgId, ctx.orgId), eq(playaResources.firstTimerOnly, false));

    const rows = await ctx.db
      .select({
        id: playaResources.id,
        title: playaResources.title,
        summary: playaResources.summary,
        externalUrl: playaResources.externalUrl,
        icon: playaResources.icon,
        category: playaResources.category,
        firstTimerOnly: playaResources.firstTimerOnly,
      })
      .from(playaResources)
      .where(conditions)
      .orderBy(asc(playaResources.sortOrder));

    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      summary: r.summary ?? null,
      external_url: r.externalUrl ?? null,
      icon: r.icon ?? null,
      category: r.category,
      first_timer_only: r.firstTimerOnly ?? false,
    }));
  }),

  /** Get Burning Man playa events for the current year. */
  getPlayaEvents: protectedProcedure.query(async () => {
    return getCachedEvents();
  }),

  /** Get Burning Man playa art installations for the current year. */
  getPlayaArt: protectedProcedure.query(async () => {
    return getCachedArt();
  }),

  /** Search playa events by keyword. */
  searchPlayaEvents: protectedProcedure.input(z.object({ query: z.string() })).query(async ({ input }) => {
    const events = await getCachedEvents();
    const searchLower = input.query.toLowerCase();

    return events.filter(
      (event) =>
        event.title.toLowerCase().includes(searchLower) ||
        event.description?.toLowerCase().includes(searchLower) ||
        event.hosted_by_camp?.toLowerCase().includes(searchLower),
    );
  }),

  /** Filter playa events by type. */
  filterPlayaEventsByType: protectedProcedure.input(z.object({ eventType: z.string() })).query(async ({ input }) => {
    const events = await getCachedEvents();
    return events.filter((event) => event.event_type === input.eventType);
  }),
  // ---------------------------------------------------------------------------
  // Bikes (member) — src/app/(app)/(portal)/member/bikes/actions.ts
  // ---------------------------------------------------------------------------

  /** Reserve a bike (member side). */
  reserveBike: protectedProcedure
    .input(z.object({ userId: z.string(), bikeTypeId: z.string() }))
    .mutation(async ({ input, ctx }) => {
      // Get bike type details for deposit amount
      const [bikeType] = await ctx.db
        .select({ depositAmount: bikeTypes.depositAmount })
        .from(bikeTypes)
        .where(and(eq(bikeTypes.id, input.bikeTypeId), eq(bikeTypes.orgId, ctx.orgId)))
        .limit(1);

      if (!bikeType) {
        throw new NotFoundError("Bike type");
      }

      // Check if user already has an active rental
      const [existingRental] = await ctx.db
        .select({ id: bikeRentals.id })
        .from(bikeRentals)
        .where(
          and(
            eq(bikeRentals.memberId, input.userId),
            eq(bikeRentals.year, new Date().getFullYear()),
            notInArray(bikeRentals.status, ["returned", "cancelled"]),
            eq(bikeRentals.orgId, ctx.orgId),
          ),
        )
        .limit(1);

      if (existingRental) {
        throw new ConflictError("You already have an active bike reservation");
      }

      // Check if user has signed the bike waiver
      const [waiverDoc] = await ctx.db
        .select({ id: documents.id })
        .from(documents)
        .where(
          and(eq(documents.documentType, "bike_waiver"), eq(documents.isActive, true), eq(documents.orgId, ctx.orgId)),
        )
        .limit(1);

      let waiverSigned = false;
      let waiverDocId: string | null = null;

      if (waiverDoc) {
        const [signature] = await ctx.db
          .select({ id: documentSignatures.id })
          .from(documentSignatures)
          .where(
            and(
              eq(documentSignatures.documentId, waiverDoc.id),
              eq(documentSignatures.userId, input.userId),
              eq(documentSignatures.orgId, ctx.orgId),
            ),
          )
          .limit(1);

        waiverSigned = !!signature;
        waiverDocId = waiverDoc.id;
      }

      await ctx.db.insert(bikeRentals).values({
        memberId: input.userId,
        typeId: input.bikeTypeId,
        year: new Date().getFullYear(),
        status: waiverSigned ? "pending_payment" : "pending_waiver",
        depositAmount: bikeType.depositAmount,
        waiverSignedAt: waiverSigned ? new Date().toISOString() : null,
        waiverDocumentId: waiverSigned ? waiverDocId : null,
        orgId: ctx.orgId,
      });
    }),

  /** Cancel a bike rental (member side). */
  cancelBikeRental: protectedProcedure.input(z.object({ rentalId: z.string() })).mutation(async ({ input, ctx }) => {
    await ctx.db
      .update(bikeRentals)
      .set({ status: "cancelled" })
      .where(and(eq(bikeRentals.id, input.rentalId), eq(bikeRentals.orgId, ctx.orgId)));
  }),

  // ---------------------------------------------------------------------------
  // Packing list admin — src/app/(app)/(portal)/admin/packing-list/actions.ts
  // ---------------------------------------------------------------------------

  /** Create a packing list category (admin). */
  createPackingCategory: protectedProcedure
    .input(z.object({ name: z.string(), sortOrder: z.number().optional() }))
    .mutation(async ({ input, ctx }) => {
      await ctx.db.insert(packingListCategories).values({
        name: input.name,
        sortOrder: input.sortOrder ?? 0,
        orgId: ctx.orgId,
      });
    }),

  /** Update a packing list category (admin). */
  updatePackingCategory: protectedProcedure
    .input(z.object({ id: z.string(), name: z.string(), sortOrder: z.number().optional() }))
    .mutation(async ({ input, ctx }) => {
      await ctx.db
        .update(packingListCategories)
        .set({ name: input.name, sortOrder: input.sortOrder ?? 0 })
        .where(and(eq(packingListCategories.id, input.id), eq(packingListCategories.orgId, ctx.orgId)));
    }),

  /** Delete a packing list category (admin). */
  deletePackingCategory: protectedProcedure
    .input(z.object({ categoryId: z.string() }))
    .mutation(async ({ input, ctx }) => {
      await ctx.db
        .delete(packingListCategories)
        .where(and(eq(packingListCategories.id, input.categoryId), eq(packingListCategories.orgId, ctx.orgId)));
    }),

  /** Create a packing list item (admin). */
  createPackingItem: protectedProcedure
    .input(
      z.object({
        categoryId: z.string(),
        name: z.string(),
        notes: z.string().nullable().optional(),
        sortOrder: z.number().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await ctx.db.insert(packingListItems).values({
        categoryId: input.categoryId,
        name: input.name,
        notes: input.notes || null,
        sortOrder: input.sortOrder ?? 0,
        orgId: ctx.orgId,
      });
    }),

  /** Update a packing list item (admin). */
  updatePackingItem: protectedProcedure
    .input(
      z.object({
        id: z.string(),
        categoryId: z.string(),
        name: z.string(),
        notes: z.string().nullable().optional(),
        sortOrder: z.number().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await ctx.db
        .update(packingListItems)
        .set({
          categoryId: input.categoryId,
          name: input.name,
          notes: input.notes || null,
          sortOrder: input.sortOrder ?? 0,
        })
        .where(and(eq(packingListItems.id, input.id), eq(packingListItems.orgId, ctx.orgId)));
    }),

  /** Delete a packing list item (admin). */
  deletePackingItem: protectedProcedure.input(z.object({ itemId: z.string() })).mutation(async ({ input, ctx }) => {
    await ctx.db
      .delete(packingListItems)
      .where(and(eq(packingListItems.id, input.itemId), eq(packingListItems.orgId, ctx.orgId)));
  }),

  // ---------------------------------------------------------------------------
  // Bikes admin — src/app/(app)/(portal)/admin/bikes/actions.ts
  // ---------------------------------------------------------------------------

  /** Check out a bike to a member (admin). */
  checkoutBike: protectedProcedure
    .input(z.object({ rentalId: z.string(), bikeInventoryId: z.string() }))
    .mutation(async ({ input, ctx }) => {
      // Get the rental
      const [rental] = await ctx.db
        .select({ memberId: bikeRentals.memberId })
        .from(bikeRentals)
        .where(and(eq(bikeRentals.id, input.rentalId), eq(bikeRentals.orgId, ctx.orgId)))
        .limit(1);

      if (!rental) {
        throw new NotFoundError("Rental");
      }

      // Update the bike inventory to mark as rented
      await ctx.db
        .update(bikeInventory)
        .set({
          status: "rented",
          currentRenterId: rental.memberId,
          updatedAt: new Date().toISOString(),
        })
        .where(and(eq(bikeInventory.id, input.bikeInventoryId), eq(bikeInventory.orgId, ctx.orgId)));

      // Update the rental record
      await ctx.db
        .update(bikeRentals)
        .set({
          bikeId: input.bikeInventoryId,
          status: "checked_out",
          checkedOutAt: new Date().toISOString(),
          checkedOutBy: ctx.profileId,
          updatedAt: new Date().toISOString(),
        })
        .where(and(eq(bikeRentals.id, input.rentalId), eq(bikeRentals.orgId, ctx.orgId)));
    }),

  /** Return a bike and update deposit status (admin). */
  returnBike: protectedProcedure
    .input(
      z.object({
        rentalId: z.string(),
        depositStatus: z.enum(["refunded", "forfeited"]),
        damageNotes: z.string().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      // Get the rental with bike info
      const [rental] = await ctx.db
        .select({ bikeId: bikeRentals.bikeId })
        .from(bikeRentals)
        .where(and(eq(bikeRentals.id, input.rentalId), eq(bikeRentals.orgId, ctx.orgId)))
        .limit(1);

      if (!rental?.bikeId) {
        throw new NotFoundError("Rental or bike");
      }

      // Update the bike inventory to mark as available
      await ctx.db
        .update(bikeInventory)
        .set({
          status: "available",
          currentRenterId: null,
          notes: input.damageNotes || null,
          updatedAt: new Date().toISOString(),
        })
        .where(and(eq(bikeInventory.id, rental.bikeId), eq(bikeInventory.orgId, ctx.orgId)));

      // Update the rental record
      await ctx.db
        .update(bikeRentals)
        .set({
          status: "returned",
          returnedAt: new Date().toISOString(),
          returnedTo: ctx.profileId,
          depositStatus: input.depositStatus,
          damageNotes: input.damageNotes || null,
          updatedAt: new Date().toISOString(),
        })
        .where(and(eq(bikeRentals.id, input.rentalId), eq(bikeRentals.orgId, ctx.orgId)));
    }),

  /** Add a bike to inventory (admin). */
  addBikeToInventory: protectedProcedure
    .input(
      z.object({
        bikeId: z.string(),
        typeId: z.string(),
        notes: z.string().nullable().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await ctx.db.insert(bikeInventory).values({
        bikeId: input.bikeId,
        typeId: input.typeId,
        notes: input.notes || null,
        orgId: ctx.orgId,
      });
    }),

  /** Update a bike's inventory status (admin). */
  updateBikeStatus: protectedProcedure
    .input(
      z.object({
        bikeId: z.string(),
        status: z.string(),
        notes: z.string().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await ctx.db
        .update(bikeInventory)
        .set({
          status: input.status,
          notes: input.notes || null,
          updatedAt: new Date().toISOString(),
        })
        .where(and(eq(bikeInventory.id, input.bikeId), eq(bikeInventory.orgId, ctx.orgId)));
    }),
});
