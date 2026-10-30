import { and, asc, desc, eq, inArray, isNull, notInArray } from "drizzle-orm";

import { dbAdmin } from "../client";
import { bikeInventory, bikeRentals, bikeTypes, profiles } from "../schema/schema";

/** Bike inventory statuses allowed by the bike_inventory_status_check constraint. */
export type BikeStatus = "available" | "rented" | "maintenance" | "retired";

/** Bike ownership values allowed by the bike_ownership enum. */
export type BikeOwnership = "camp_owned" | "member_stored";

type ListBikesFilters = {
  /** Filter by inventory status. */
  status?: BikeStatus;
  /** Filter by bike type. */
  typeId?: string;
};

/**
 * List the bike fleet for an org, including each bike's type and current
 * renter. Optionally filtered by status and/or type.
 */
export async function listBikes(orgId: string, filters: ListBikesFilters = {}) {
  const conditions = [eq(bikeInventory.orgId, orgId)];
  if (filters.status !== undefined) conditions.push(eq(bikeInventory.status, filters.status));
  if (filters.typeId !== undefined) conditions.push(eq(bikeInventory.typeId, filters.typeId));

  return dbAdmin.query.bikeInventory.findMany({
    where: and(...conditions),
    orderBy: [asc(bikeInventory.bikeId)],
    with: {
      // FKs are single-column IDs; dbAdmin would otherwise join foreign-org rows.
      bikeType: { columns: { id: true, name: true }, where: eq(bikeTypes.orgId, orgId) },
      profile_currentRenterId: { columns: { id: true, name: true }, where: eq(profiles.orgId, orgId) },
    },
  });
}

/** List camp-owned inventory for the admin bike page. */
export async function listAdminBikeInventory(orgId: string) {
  return dbAdmin.query.bikeInventory.findMany({
    where: and(eq(bikeInventory.orgId, orgId), eq(bikeInventory.ownershipType, "camp_owned")),
    orderBy: [asc(bikeInventory.bikeId)],
    with: {
      bikeType: { columns: { name: true }, where: eq(bikeTypes.orgId, orgId) },
      profile_currentRenterId: { columns: { name: true }, where: eq(profiles.orgId, orgId) },
    },
  });
}

/** List active bike types for the admin add-bike form. */
export async function listActiveBikeTypes(orgId: string) {
  return dbAdmin.query.bikeTypes.findMany({
    where: and(eq(bikeTypes.orgId, orgId), eq(bikeTypes.isActive, true)),
    orderBy: [asc(bikeTypes.name)],
    columns: { id: true, name: true },
  });
}

/** List a camp year's open rentals for the admin bike page. */
export async function listAdminBikeRentals(orgId: string, year: number) {
  const rows = await dbAdmin.query.bikeRentals.findMany({
    where: and(
      eq(bikeRentals.orgId, orgId),
      isNull(bikeRentals.eventId),
      eq(bikeRentals.year, year),
      notInArray(bikeRentals.status, ["returned", "cancelled"]),
    ),
    orderBy: [desc(bikeRentals.createdAt)],
    with: {
      profile_memberId: { columns: { name: true, email: true }, where: eq(profiles.orgId, orgId) },
      bikeType: { columns: { name: true }, where: eq(bikeTypes.orgId, orgId) },
      bikeInventory: { columns: { bikeId: true }, where: eq(bikeInventory.orgId, orgId) },
    },
  });
  return rows.map((rental) => {
    if (rental.year === null) throw new Error("Legacy bike rental is missing its year");
    return { ...rental, year: rental.year };
  });
}

/** Get a single bike by ID, scoped to the org. */
export async function getBikeById(id: string, orgId: string) {
  return dbAdmin.query.bikeInventory.findFirst({
    where: and(eq(bikeInventory.id, id), eq(bikeInventory.orgId, orgId)),
    with: {
      bikeType: { columns: { id: true, name: true }, where: eq(bikeTypes.orgId, orgId) },
      profile_currentRenterId: { columns: { id: true, name: true }, where: eq(profiles.orgId, orgId) },
    },
  });
}

/** Thrown by {@link createBike} when the human-readable bikeId already exists. */
export class DuplicateBikeIdError extends Error {
  constructor(message = "A bike with this bikeId already exists") {
    super(message);
    this.name = "DuplicateBikeIdError";
  }
}

/**
 * Create a bike in the fleet. Mirrors the portal's `addBikeToInventory`.
 * Returns the new bike's id. Throws {@link DuplicateBikeIdError} when the
 * (globally unique) `bikeId` is already taken.
 */
export async function createBike(input: {
  orgId: string;
  bikeId: string;
  typeId: string;
  notes?: string | null;
  ownershipType?: BikeOwnership;
}): Promise<{ id: string }> {
  // Cross-tenant guard: the bike type must belong to the same org before we
  // create inventory referencing it, so a globally-valid typeId from another
  // org can't be attached.
  const bikeType = await dbAdmin.query.bikeTypes.findFirst({
    where: and(eq(bikeTypes.id, input.typeId), eq(bikeTypes.orgId, input.orgId)),
    columns: { id: true },
  });
  if (!bikeType) throw new BikeNotFoundError("Bike type not found");

  let row: { id: string } | undefined;
  try {
    [row] = await dbAdmin
      .insert(bikeInventory)
      .values({
        bikeId: input.bikeId,
        typeId: input.typeId,
        notes: input.notes ?? null,
        ownershipType: input.ownershipType ?? "camp_owned",
        orgId: input.orgId,
      })
      .returning({ id: bikeInventory.id });
  } catch (err) {
    // Only the bikeId uniqueness (bike_inventory_bike_id_key) maps to a
    // DuplicateBikeIdError. Re-throw other 23505 unique_violations unchanged so
    // future constraints aren't misclassified as a duplicate bikeId.
    if (err && typeof err === "object" && "code" in err && err.code === "23505") {
      // postgres-js exposes the violated constraint as `constraint`; some
      // drivers use `constraint_name` — read either.
      const constraint =
        "constraint" in err ? err.constraint : "constraint_name" in err ? err.constraint_name : undefined;
      const detail = "detail" in err && typeof err.detail === "string" ? err.detail : "";
      if (constraint === "bike_inventory_bike_id_key" || detail.includes("bike_id")) {
        throw new DuplicateBikeIdError();
      }
    }
    throw err;
  }

  if (!row) throw new Error("Failed to create bike");
  return row;
}

/**
 * Update a bike's mutable fields. Mirrors the portal's `updateBikeStatus`
 * but also allows updating notes/typeId. Returns the updated id or null
 * when no row matched (wrong org / not found).
 */
export async function updateBike(
  id: string,
  orgId: string,
  patch: { status?: BikeStatus; notes?: string | null; typeId?: string },
): Promise<{ id: string } | null> {
  if (patch.typeId !== undefined) {
    const bikeType = await dbAdmin.query.bikeTypes.findFirst({
      where: and(eq(bikeTypes.id, patch.typeId), eq(bikeTypes.orgId, orgId)),
      columns: { id: true },
    });
    if (!bikeType) throw new BikeNotFoundError("Bike type not found");
  }

  const set: Record<string, unknown> = { updatedAt: new Date().toISOString() };
  if (patch.status !== undefined) set.status = patch.status;
  if (patch.notes !== undefined) set.notes = patch.notes ?? null;
  if (patch.typeId !== undefined) set.typeId = patch.typeId;

  const [row] = await dbAdmin
    .update(bikeInventory)
    .set(set)
    .where(and(eq(bikeInventory.id, id), eq(bikeInventory.orgId, orgId)))
    .returning({ id: bikeInventory.id });

  return row ?? null;
}

export class BikeNotFoundError extends Error {
  constructor(message = "Bike not found") {
    super(message);
    this.name = "BikeNotFoundError";
  }
}

export class BikeConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BikeConflictError";
  }
}

/**
 * Assign a bike to a member. Mirrors the portal's `checkoutBike`: flips the
 * bike `available → rented` (guarded so a concurrent assignment can't claim
 * the same bike) and stamps `currentRenterId`. If the member has a `reserved`
 * rental for this bike's type, that rental is advanced to `checked_out`;
 * otherwise a fresh `checked_out` rental row is created. All writes happen in
 * one transaction so the bike + rental can't drift out of sync.
 *
 * Throws `BikeNotFoundError` when the bike doesn't exist in the org and
 * `BikeConflictError` when the bike isn't available (409).
 */
export async function assignBike(input: {
  orgId: string;
  bikeId: string;
  memberId: string;
  year: number;
  assignedByProfileId?: string;
}): Promise<{ rentalId: string }> {
  return dbAdmin.transaction(async (tx) => {
    const bike = await tx.query.bikeInventory.findFirst({
      where: and(eq(bikeInventory.id, input.bikeId), eq(bikeInventory.orgId, input.orgId)),
      columns: { id: true, typeId: true, status: true },
    });
    if (!bike) throw new BikeNotFoundError();

    const member = await tx.query.profiles.findFirst({
      where: and(eq(profiles.id, input.memberId), eq(profiles.orgId, input.orgId)),
      columns: { id: true },
    });
    if (!member) throw new BikeNotFoundError("Member not found");

    // Guard inventory state — only flip to rented if currently available.
    const inventoryUpdate = await tx
      .update(bikeInventory)
      .set({
        status: "rented",
        currentRenterId: input.memberId,
        updatedAt: new Date().toISOString(),
      })
      .where(
        and(
          eq(bikeInventory.id, input.bikeId),
          eq(bikeInventory.orgId, input.orgId),
          eq(bikeInventory.status, "available"),
        ),
      )
      .returning({ id: bikeInventory.id });
    if (inventoryUpdate.length === 0) {
      throw new BikeConflictError("Bike is not available for assignment");
    }

    // Advance the member's existing reserved rental of this type, if any;
    // otherwise create a fresh checked_out rental. Either way the rental
    // points at the assigned bike.
    const reserved = await tx.query.bikeRentals.findFirst({
      where: and(
        eq(bikeRentals.memberId, input.memberId),
        isNull(bikeRentals.eventId),
        eq(bikeRentals.year, input.year),
        eq(bikeRentals.typeId, bike.typeId),
        eq(bikeRentals.status, "reserved"),
        eq(bikeRentals.orgId, input.orgId),
      ),
      columns: { id: true },
    });

    if (reserved) {
      const rentalUpdate = await tx
        .update(bikeRentals)
        .set({
          bikeId: input.bikeId,
          status: "checked_out",
          checkedOutAt: new Date().toISOString(),
          checkedOutBy: input.assignedByProfileId ?? null,
          updatedAt: new Date().toISOString(),
        })
        .where(
          and(
            eq(bikeRentals.id, reserved.id),
            eq(bikeRentals.orgId, input.orgId),
            // Concurrent cancel can flip reserved → cancelled between the read
            // and this write; require reserved so we don't resurrect a cancel.
            eq(bikeRentals.status, "reserved"),
          ),
        )
        .returning({ id: bikeRentals.id });
      if (rentalUpdate.length === 0) {
        throw new BikeConflictError("Rental is no longer reserved for checkout");
      }
      return { rentalId: reserved.id };
    }

    // No reservation of this type to advance — enforce the single-active-rental
    // rule before creating a fresh rental, matching registerBikeInterest. A
    // member with any other non-terminal rental can't be assigned a new bike.
    const otherActive = await tx.query.bikeRentals.findFirst({
      where: and(
        eq(bikeRentals.memberId, input.memberId),
        eq(bikeRentals.orgId, input.orgId),
        isNull(bikeRentals.eventId),
        eq(bikeRentals.year, input.year),
        notInArray(bikeRentals.status, ["returned", "cancelled"]),
      ),
      columns: { id: true },
    });
    if (otherActive) {
      throw new BikeConflictError("Member already has an active bike rental");
    }

    const [created] = await tx
      .insert(bikeRentals)
      .values({
        memberId: input.memberId,
        bikeId: input.bikeId,
        typeId: bike.typeId,
        status: "checked_out",
        checkedOutAt: new Date().toISOString(),
        checkedOutBy: input.assignedByProfileId ?? null,
        year: input.year,
        orgId: input.orgId,
      })
      .returning({ id: bikeRentals.id });
    if (!created) throw new Error("Failed to create rental");
    return { rentalId: created.id };
  });
}

/**
 * Register a member's interest in a bike of a given type. Mirrors the portal's
 * member `reserveBike` action: creates a `bikeRentals` row in `pending_waiver`
 * status (the queue's entry state). Guards against a member holding more than
 * one active rental in a year (409). The caller supplies `year` (the route
 * defaults it to the current local year to match the portal).
 *
 * Throws `BikeConflictError` when the member already has an active rental.
 */
export async function registerBikeInterest(input: {
  orgId: string;
  memberId: string;
  typeId: string;
  year: number;
}): Promise<{ rentalId: string }> {
  return dbAdmin.transaction(async (tx) => {
    const [member, bikeType] = await Promise.all([
      tx.query.profiles.findFirst({
        where: and(eq(profiles.id, input.memberId), eq(profiles.orgId, input.orgId)),
        columns: { id: true },
      }),
      tx.query.bikeTypes.findFirst({
        where: and(eq(bikeTypes.id, input.typeId), eq(bikeTypes.orgId, input.orgId)),
        columns: { id: true },
      }),
    ]);
    if (!member) throw new BikeNotFoundError("Member not found");
    if (!bikeType) throw new BikeNotFoundError("Bike type not found");

    const existing = await tx.query.bikeRentals.findFirst({
      where: and(
        eq(bikeRentals.memberId, input.memberId),
        isNull(bikeRentals.eventId),
        eq(bikeRentals.year, input.year),
        notInArray(bikeRentals.status, ["returned", "cancelled"]),
        eq(bikeRentals.orgId, input.orgId),
      ),
      columns: { id: true },
    });
    if (existing) {
      throw new BikeConflictError("Member already has an active bike reservation");
    }

    const [row] = await tx
      .insert(bikeRentals)
      .values({
        memberId: input.memberId,
        typeId: input.typeId,
        year: input.year,
        status: "pending_waiver",
        orgId: input.orgId,
      })
      .returning({ id: bikeRentals.id });
    if (!row) throw new Error("Failed to register bike interest");
    return { rentalId: row.id };
  });
}

/**
 * Return a member's current (non-terminal) bike rentals for the org, with the
 * assigned bike + type. Used by the member "my bike status" endpoint — scoped
 * to the calling member so a member only ever sees their own rentals.
 */
export async function getMemberBikeStatus(orgId: string, memberId: string) {
  return dbAdmin.query.bikeRentals.findMany({
    where: and(
      eq(bikeRentals.memberId, memberId),
      eq(bikeRentals.orgId, orgId),
      notInArray(bikeRentals.status, ["returned", "cancelled"]),
    ),
    orderBy: [asc(bikeRentals.createdAt)],
    with: {
      bikeInventory: { columns: { id: true, bikeId: true, status: true } },
      bikeType: { columns: { id: true, name: true } },
    },
  });
}

/** Statuses from which a member may cancel (matches portal-data `canCancelRental`). */
const CANCELLABLE_RENTAL_STATUSES = ["pending_waiver", "pending_payment", "reserved"] as const;

/**
 * Cancel a member's in-house fleet rental. Owner + org scoped. The UPDATE
 * itself requires a cancellable status so a concurrent checkout cannot be
 * overwritten as cancelled. Throws {@link BikeNotFoundError} when the rental
 * is missing, not owned, or not in a cancellable status (404 at the HTTP edge).
 */
export async function cancelBikeRental(input: {
  orgId: string;
  memberId: string;
  rentalId: string;
}): Promise<{ id: string }> {
  const [updated] = await dbAdmin
    .update(bikeRentals)
    .set({ status: "cancelled", updatedAt: new Date().toISOString() })
    .where(
      and(
        eq(bikeRentals.id, input.rentalId),
        eq(bikeRentals.memberId, input.memberId),
        eq(bikeRentals.orgId, input.orgId),
        inArray(bikeRentals.status, [...CANCELLABLE_RENTAL_STATUSES]),
      ),
    )
    .returning({ id: bikeRentals.id });

  if (!updated) throw new BikeNotFoundError("Rental not found or cannot be cancelled");
  return updated;
}
