import { TRPCError } from "@trpc/server";
import { and, asc, count, eq, notInArray } from "drizzle-orm";
import { z } from "zod";

import {
  bikeInventory,
  bikeRentals,
  bikeTypes,
  documentSignatures,
  documents,
  memberChecklistProgress,
  memberCustomChecklistItems,
  memberCustomPackingItems,
  memberPackingItems,
  packingListCategories,
  packingListItems,
  playaResources,
  rideshareOffers,
  ridesharePassengers,
  rideshareRequests,
  summerCampRsvps,
  summerCampTaskSignups,
  summerCampTasks,
} from "../../../../../packages/db/src/schema/schema.js";
import { ConflictError, NotFoundError } from "../../lib/errors.js";
import { protectedProcedure, router } from "../trpc.js";

/**
 * Member features router — checklist, packing, playa resources, summer camp,
 * rideshare, bikes (member + admin sides), and admin packing list management.
 *
 * Sources:
 *   - src/app/(app)/(portal)/member/checklist/actions.ts
 *   - src/app/(app)/(portal)/member/packing/actions.ts
 *   - src/app/(app)/(portal)/member/playa/actions.ts
 *   - src/app/(app)/(portal)/member/summer-camp/actions.ts
 *   - src/app/(app)/(portal)/member/rideshare/actions.ts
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

async function fetchFromBurningManAPI<T>(endpoint: string): Promise<T | null> {
  const apiKey = process.env.BURNING_MAN_API_KEY;
  if (!apiKey) return null;

  try {
    const response = await fetch(`${BURNING_MAN_API_BASE}${endpoint}`, {
      headers: {
        Authorization: `apikey ${apiKey}`,
        Accept: "application/json",
      },
    });

    if (!response.ok) return null;
    return response.json() as Promise<T>;
  } catch {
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

      const year = new Date().getFullYear();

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

      const year = new Date().getFullYear();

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
        status: z.enum(["review", "camp_has", "have", "need", "packed"]),
        isCustom: z.boolean().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const userId = ctx.profileId;
      if (!userId) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
      }

      const year = new Date().getFullYear();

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
        priority: z.enum(["must", "nice", "optional", "na"]).optional(),
        notes: z.string().nullable().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const userId = ctx.profileId;
      if (!userId) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
      }

      const year = new Date().getFullYear();

      await ctx.db.insert(memberCustomPackingItems).values({
        userId,
        categoryId: input.categoryId,
        name: input.name.trim(),
        priority: input.priority || "nice",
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
  // Summer Camp — src/app/(app)/(portal)/member/summer-camp/actions.ts
  // ---------------------------------------------------------------------------

  /** Submit or update an RSVP for a summer camp event. */
  submitRSVP: protectedProcedure
    .input(
      z.object({
        userId: z.string(),
        eventId: z.string(),
        nightsAttending: z.array(z.string()),
        isDayTripOnly: z.boolean(),
        dietaryRestrictions: z.string().optional(),
        notes: z.string().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const values = {
        userId: input.userId,
        eventId: input.eventId,
        status: "confirmed",
        nightsAttending: input.nightsAttending,
        isDayTripOnly: input.isDayTripOnly,
        dietaryRestrictions: input.dietaryRestrictions || null,
        notes: input.notes || null,
        owesFood: true,
        updatedAt: new Date().toISOString(),
        orgId: ctx.orgId,
      };

      // Check if RSVP exists
      const [existing] = await ctx.db
        .select({ id: summerCampRsvps.id })
        .from(summerCampRsvps)
        .where(
          and(
            eq(summerCampRsvps.userId, input.userId),
            eq(summerCampRsvps.eventId, input.eventId),
            eq(summerCampRsvps.orgId, ctx.orgId),
          ),
        )
        .limit(1);

      if (existing) {
        await ctx.db
          .update(summerCampRsvps)
          .set(values)
          .where(and(eq(summerCampRsvps.id, existing.id), eq(summerCampRsvps.orgId, ctx.orgId)));
      } else {
        await ctx.db.insert(summerCampRsvps).values(values);
      }
    }),

  /** Cancel an RSVP. */
  cancelRSVP: protectedProcedure.input(z.object({ rsvpId: z.string() })).mutation(async ({ input, ctx }) => {
    const [rsvp] = await ctx.db
      .select({ userId: summerCampRsvps.userId })
      .from(summerCampRsvps)
      .where(and(eq(summerCampRsvps.id, input.rsvpId), eq(summerCampRsvps.orgId, ctx.orgId)))
      .limit(1);

    if (!rsvp) {
      throw new NotFoundError("RSVP");
    }

    await ctx.db
      .update(summerCampRsvps)
      .set({ status: "cancelled", updatedAt: new Date().toISOString() })
      .where(and(eq(summerCampRsvps.id, input.rsvpId), eq(summerCampRsvps.orgId, ctx.orgId)));
  }),

  /** Sign up for a summer camp task. */
  signUpForTask: protectedProcedure
    .input(z.object({ userId: z.string(), taskId: z.string() }))
    .mutation(async ({ input, ctx }) => {
      // Check if task is full
      const [task] = await ctx.db
        .select({ maxSignups: summerCampTasks.maxSignups })
        .from(summerCampTasks)
        .where(and(eq(summerCampTasks.id, input.taskId), eq(summerCampTasks.orgId, ctx.orgId)))
        .limit(1);

      if (task?.maxSignups) {
        const [{ signupCount }] = await ctx.db
          .select({ signupCount: count() })
          .from(summerCampTaskSignups)
          .where(eq(summerCampTaskSignups.taskId, input.taskId));

        if (signupCount >= task.maxSignups) {
          throw new ConflictError("This task is full");
        }
      }

      await ctx.db.insert(summerCampTaskSignups).values({
        taskId: input.taskId,
        userId: input.userId,
        orgId: ctx.orgId,
      });
    }),

  /** Cancel a task signup. */
  cancelTaskSignup: protectedProcedure
    .input(z.object({ userId: z.string(), taskId: z.string() }))
    .mutation(async ({ input, ctx }) => {
      await ctx.db
        .delete(summerCampTaskSignups)
        .where(
          and(
            eq(summerCampTaskSignups.userId, input.userId),
            eq(summerCampTaskSignups.taskId, input.taskId),
            eq(summerCampTaskSignups.orgId, ctx.orgId),
          ),
        );
    }),

  // ---------------------------------------------------------------------------
  // Rideshare — src/app/(app)/(portal)/member/rideshare/actions.ts
  // ---------------------------------------------------------------------------

  /** Create a ride offer. */
  createRideOffer: protectedProcedure
    .input(
      z.object({
        userId: z.string(),
        departureCity: z.string(),
        departureState: z.string().nullable().optional(),
        departureDate: z.string(),
        departureTime: z.string().nullable().optional(),
        destination: z.string().optional(),
        seatsAvailable: z.number(),
        seatsTotal: z.number(),
        cargoSpace: z.string().nullable().optional(),
        vehicleDescription: z.string().nullable().optional(),
        hasVehiclePass: z.boolean().optional(),
        notes: z.string().nullable().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await ctx.db.insert(rideshareOffers).values({
        driverId: input.userId,
        year: new Date().getFullYear(),
        departureCity: input.departureCity,
        departureState: input.departureState || null,
        departureDate: input.departureDate,
        departureTime: input.departureTime || null,
        destination: input.destination || "Black Rock City",
        seatsAvailable: input.seatsAvailable,
        seatsTotal: input.seatsTotal,
        cargoSpace: input.cargoSpace || null,
        vehicleDescription: input.vehicleDescription || null,
        hasVehiclePass: input.hasVehiclePass ?? false,
        notes: input.notes || null,
        orgId: ctx.orgId,
      });
    }),

  /** Create a ride request. */
  createRideRequest: protectedProcedure
    .input(
      z.object({
        userId: z.string(),
        pickupCity: z.string(),
        pickupState: z.string().nullable().optional(),
        preferredDate: z.string().nullable().optional(),
        flexibleDates: z.boolean().optional(),
        passengersCount: z.number().optional(),
        cargoNeeds: z.string().nullable().optional(),
        notes: z.string().nullable().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await ctx.db.insert(rideshareRequests).values({
        passengerId: input.userId,
        year: new Date().getFullYear(),
        pickupCity: input.pickupCity,
        pickupState: input.pickupState || null,
        preferredDate: input.preferredDate || null,
        flexibleDates: input.flexibleDates ?? false,
        passengersCount: input.passengersCount || 1,
        cargoNeeds: input.cargoNeeds || null,
        notes: input.notes || null,
        orgId: ctx.orgId,
      });
    }),

  /** Request to join a ride offer. */
  requestToJoinRide: protectedProcedure
    .input(z.object({ offerId: z.string(), passengerId: z.string() }))
    .mutation(async ({ input, ctx }) => {
      await ctx.db.insert(ridesharePassengers).values({
        offerId: input.offerId,
        passengerId: input.passengerId,
        status: "pending",
        orgId: ctx.orgId,
      });
    }),

  /** Cancel a ride offer. */
  cancelRideOffer: protectedProcedure.input(z.object({ offerId: z.string() })).mutation(async ({ input, ctx }) => {
    await ctx.db
      .update(rideshareOffers)
      .set({ isActive: false })
      .where(and(eq(rideshareOffers.id, input.offerId), eq(rideshareOffers.orgId, ctx.orgId)));
  }),

  /** Cancel a ride request. */
  cancelRideRequest: protectedProcedure.input(z.object({ requestId: z.string() })).mutation(async ({ input, ctx }) => {
    await ctx.db
      .update(rideshareRequests)
      .set({ isActive: false })
      .where(and(eq(rideshareRequests.id, input.requestId), eq(rideshareRequests.orgId, ctx.orgId)));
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
        priority: z.string(),
        notes: z.string().nullable().optional(),
        sortOrder: z.number().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await ctx.db.insert(packingListItems).values({
        categoryId: input.categoryId,
        name: input.name,
        priority: input.priority,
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
        priority: z.string(),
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
          priority: input.priority,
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
