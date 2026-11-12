import type { NextRequest } from "next/server";

import { annualRows } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { bikeInventory, bikeRentals, bikeTypes, documentSignatures, documents, profiles } from "@playa-os/db/schema";
import { loadBikeWaiverStatus } from "@playa-os/portal-data/bikes/waiver-scope";
import { reserveEventBike } from "@playa-os/portal-data/bikes/writers";
import { bikeRentalScopeCondition } from "@playa-os/portal-data/members/bike-rental-scope";
import { assertAnnualBikeYearOpen, MemberBikeError } from "@playa-os/portal-data/members/bikes";
import { lockOrgShare } from "@playa-os/portal-data/participation/org-lock";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { apiErrorFromThrown } from "@playa-os/portal-infra/api/error-response";
import { EventReadOnlyError } from "@playa-os/portal-infra/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, notInArray } from "drizzle-orm";
import { z } from "zod";

import { getMemberApiEventScope, isRefusedForArchivedEvent, type MemberApiUser } from "@/lib/member-api-scope";
import { apiEventScopeError, type RenderableEventScope } from "@/lib/request-event-scope";

/**
 * Bikes follow the request's event scope (ADR-132, playa-0i3qp.11.2.64): the selected or configured
 * year's event, or the configured year's event-less rentals. Never the server clock.
 */
const NO_CAMP_YEAR = "Bike rentals are unavailable until a camp year is configured";

/**
 * The scope a bike route may serve, or its error response. A write refused only because its event
 * is archived answers 403 read-only, as the shelter routes do.
 */
async function bikeScopeOrError(
  user: MemberApiUser,
  operation: "read_member_event" | "mutate_own",
  failure: string,
): Promise<RenderableEventScope | Response> {
  const scope = await getMemberApiEventScope(user, operation);
  if (scope.kind === "event" || scope.kind === "annual") return scope;
  if (scope.kind === "year_required" && scope.reason === "no_active_year") return apiError(NO_CAMP_YEAR, 400);
  if (operation === "mutate_own" && (await isRefusedForArchivedEvent(user, scope))) {
    return apiError(EventReadOnlyError.MESSAGE, 403);
  }
  return apiEventScopeError(scope) ?? apiError(failure, 500);
}

/** The rentals a scope shows: the event's own, or the year's event-less ones. */
function rentalScope(scope: RenderableEventScope) {
  return scope.kind === "event"
    ? ({ kind: "event", event: { id: scope.event.id } } as const)
    : ({ kind: "annual", year: scope.year } as const);
}

const reserveBikeSchema = z.object({
  bikeTypeId: z.string().uuid("Invalid bike type ID"),
});

/**
 * GET /api/member/bikes
 * Returns available bike types, user's current rental, and waiver status.
 */
export async function GET(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    const scope = await bikeScopeOrError(user, "read_member_event", "Failed to fetch bike data");
    if (scope instanceof Response) return scope;
    const orgId = user.orgId;
    const year = scope.year;

    // Fetch bike types and waiver doc in parallel, rental with explicit join
    const [types, waiverDoc] = await Promise.all([
      dbAdmin.query.bikeTypes.findMany({
        where: and(eq(bikeTypes.isActive, true), eq(bikeTypes.orgId, orgId)),
      }),
      dbAdmin.query.documents.findFirst({
        where: and(eq(documents.documentType, "bike_waiver"), eq(documents.isActive, true), eq(documents.orgId, orgId)),
      }),
    ]);

    // Fetch rental with explicit join to avoid `with:` recursion issue
    const rentalRows = await dbAdmin
      .select({
        id: bikeRentals.id,
        status: bikeRentals.status,
        depositAmount: bikeRentals.depositAmount,
        depositPaid: bikeRentals.depositPaid,
        checkedOutAt: bikeRentals.checkedOutAt,
        bikeTypeName: bikeTypes.name,
        inventoryBikeId: bikeInventory.bikeId,
      })
      .from(bikeRentals)
      .leftJoin(bikeTypes, eq(bikeRentals.typeId, bikeTypes.id))
      .leftJoin(bikeInventory, eq(bikeRentals.bikeId, bikeInventory.id))
      .where(
        and(
          eq(bikeRentals.memberId, user.id),
          eq(bikeRentals.orgId, orgId),
          bikeRentalScopeCondition(orgId, rentalScope(scope)),
          notInArray(bikeRentals.status, ["returned", "cancelled"]),
        ),
      )
      .limit(1);

    const rentalRow = rentalRows[0] ?? null;

    // Check waiver status: an event reads its own waiver and signature, as the member page does.
    let hasSignedWaiver = false;
    if (scope.kind === "event") {
      hasSignedWaiver = (await loadBikeWaiverStatus(orgId, user.id, rentalScope(scope))).signed;
    } else if (waiverDoc) {
      const signature = await dbAdmin.query.documentSignatures.findFirst({
        columns: { id: true },
        where: and(eq(documentSignatures.documentId, waiverDoc.id), eq(documentSignatures.userId, user.id)),
      });
      hasSignedWaiver = !!signature;
    }

    const bikeTypeList = types.map((t) => ({
      id: t.id,
      name: t.name,
      description: t.description,
      dailyRate: t.dailyRate,
      depositAmount: t.depositAmount,
    }));

    const currentRental = rentalRow
      ? {
          id: rentalRow.id,
          status: rentalRow.status,
          bikeTypeName: rentalRow.bikeTypeName ?? null,
          bikeId: rentalRow.inventoryBikeId ?? null,
          depositAmount: rentalRow.depositAmount,
          depositPaid: rentalRow.depositPaid,
          checkedOutAt: rentalRow.checkedOutAt,
        }
      : null;

    const eventId = scope.kind === "event" ? scope.event.id : null;
    return apiSuccess({ bikeTypes: bikeTypeList, currentRental, hasSignedWaiver, year, eventId });
  } catch (error) {
    logError(error, { action: "member/bikes" });
    return apiError("Failed to fetch bike data", 500);
  }
}

/**
 * POST /api/member/bikes
 * Reserves a bike. Validates waiver status and checks for existing active rental.
 */
export async function POST(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    const body = await request.json();
    const validated = reserveBikeSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.issues[0].message, 400);
    }

    const { bikeTypeId } = validated.data;
    const scope = await bikeScopeOrError(user, "mutate_own", "Failed to reserve bike");
    if (scope instanceof Response) return scope;
    if (scope.kind === "event") return await reserveForEvent(user, scope, bikeTypeId);
    const orgId = user.orgId;
    const year = scope.year;

    // One transaction, in the shared writer's order (reserveMemberFleetBike): the org FOR SHARE,
    // the member's profile FOR UPDATE, then the migrated-year refusal, the duplicate check and the
    // insert. The canonical-event backfill holds the org FOR NO KEY UPDATE while it moves a year to
    // an event, so the refusal waits for it. Two reservations by the same member serialize on the
    // profile, and the refusal is read on the insert's own transaction (playa-0i3qp.11.39).
    return await dbAdmin.transaction(async (tx) => {
      await lockOrgShare(tx, orgId);
      const [member] = await tx
        .select({ id: profiles.id })
        .from(profiles)
        .where(and(eq(profiles.id, user.id), eq(profiles.orgId, orgId)))
        .for("update");
      if (!member) return apiError("Profile not found", 404);
      try {
        await assertAnnualBikeYearOpen(tx, orgId, year);
      } catch (refusal) {
        if (refusal instanceof MemberBikeError) return apiError(refusal.message, 400);
        throw refusal;
      }

      // Get bike type for deposit amount
      const bikeType = await tx.query.bikeTypes.findFirst({
        columns: { depositAmount: true },
        where: and(eq(bikeTypes.id, bikeTypeId), eq(bikeTypes.orgId, orgId), eq(bikeTypes.isActive, true)),
      });

      if (!bikeType) {
        return apiError("Bike type not found", 404);
      }

      // Check for an existing active annual rental: the year's event-less ones only. An event
      // rental of the same year belongs to that event (playa-0i3qp.11.107).
      const existingRental = await tx.query.bikeRentals.findFirst({
        columns: { id: true },
        where: and(
          eq(bikeRentals.memberId, user.id),
          annualRows(bikeRentals, year),
          eq(bikeRentals.orgId, orgId),
          notInArray(bikeRentals.status, ["returned", "cancelled"]),
        ),
      });

      if (existingRental) {
        return apiError("You already have an active bike reservation", 409);
      }

      // Check waiver status
      const waiverDoc = await tx.query.documents.findFirst({
        columns: { id: true },
        where: and(eq(documents.documentType, "bike_waiver"), eq(documents.isActive, true), eq(documents.orgId, orgId)),
      });

      let waiverSigned = false;
      let waiverDocId: string | null = null;

      if (waiverDoc) {
        const signature = await tx.query.documentSignatures.findFirst({
          columns: { id: true },
          where: and(eq(documentSignatures.documentId, waiverDoc.id), eq(documentSignatures.userId, user.id)),
        });

        waiverSigned = !!signature;
        waiverDocId = waiverDoc.id;
      }

      // Create rental
      const [rental] = await tx
        .insert(bikeRentals)
        .values({
          memberId: user.id,
          typeId: bikeTypeId,
          year,
          status: waiverSigned ? "pending_payment" : "pending_waiver",
          depositAmount: bikeType.depositAmount,
          waiverSignedAt: waiverSigned ? new Date().toISOString() : null,
          waiverDocumentId: waiverSigned ? waiverDocId : null,
          orgId,
        })
        .returning({ id: bikeRentals.id, status: bikeRentals.status });

      return apiSuccess(
        {
          id: rental.id,
          status: rental.status,
          depositAmount: bikeType.depositAmount,
          waiverSigned,
        },
        201,
      );
    });
  } catch (error) {
    logError(error, { action: "member/bikes" });
    return apiError("Failed to reserve bike", 500);
  }
}

/**
 * The event path of POST: the writer the member page uses (`reserveEventBike`), so the member must
 * take part in the event and an archived event is refused inside its transaction.
 */
async function reserveForEvent(
  user: MemberApiUser,
  scope: Extract<RenderableEventScope, { kind: "event" }>,
  bikeTypeId: string,
): Promise<Response> {
  try {
    const reserveScope = { ...rentalScope(scope), year: scope.year };
    const waiver = await loadBikeWaiverStatus(user.orgId, user.id, reserveScope);
    const rental = await reserveEventBike(user.orgId, reserveScope, user.id, bikeTypeId, waiver);
    return apiSuccess(
      { id: rental.id, status: rental.status, depositAmount: rental.depositAmount, waiverSigned: waiver.signed },
      201,
    );
  } catch (error) {
    return apiErrorFromThrown(error, { action: "member/bikes", fallbackMessage: "Failed to reserve bike" });
  }
}
