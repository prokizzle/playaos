import type { NextRequest } from "next/server";

import { ApiClientError } from "@playaos/api-client";
import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { getPlayaos } from "@/lib/playaos";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { globalBackend, resolveBackend } from "@/lib/playaos/flag";

const reserveBikeSchema = z.object({
  bikeTypeId: z.string().uuid("Invalid bike type ID"),
});

/**
 * GET /api/member/bikes
 * Returns available bike types, user's current rental, and waiver status.
 */
export async function GET(request: NextRequest) {
  const playaosAuth = globalBackend() === "playaos" ? await authenticatePlayaosApi(request, false) : null;
  if (playaosAuth instanceof Response) return playaosAuth;
  const { user, supabase, error } = playaosAuth
    ? { user: playaosAuth.member, supabase: null, error: null }
    : await getAuthenticatedUser(request);

  if (error || !user || (resolveBackend("bikes") === "legacy" && !supabase)) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    if (resolveBackend("bikes") === "playaos") {
      const domain = (playaosAuth?.domains ?? getPlayaos(request.headers.get("authorization")?.slice(7) ?? ""))
        .memberBikes;
      return apiSuccess(await domain.getFleetStatus());
    }
    if (!supabase) return apiError("Unauthorized", 401);
    const year = new Date().getFullYear();

    // Fetch bike types, current rental, available inventory counts, and waiver doc in parallel
    const [typesRes, rentalRes, inventoryRes, waiverDocRes] = await Promise.all([
      supabase.from("bike_types").select("id, name, description").eq("is_active", true).order("name"),
      supabase
        .from("bike_rentals")
        .select("*, bike_type:bike_types(name), bike:bike_inventory(bike_id)")
        .eq("member_id", user.id)
        .eq("year", year)
        .not("status", "in", '("returned","cancelled")')
        .maybeSingle(),
      supabase.from("bike_inventory").select("type_id").eq("status", "available").eq("ownership_type", "camp_owned"),
      supabase.from("documents").select("id").eq("document_type", "bike_waiver").eq("is_active", true).maybeSingle(),
    ]);

    if (typesRes.error) throw typesRes.error;
    if (rentalRes.error) throw rentalRes.error;
    if (inventoryRes.error) throw inventoryRes.error;
    if (waiverDocRes.error) throw waiverDocRes.error;

    // Build available count per type from inventory
    const availableByType: Record<string, number> = {};
    for (const row of inventoryRes.data ?? []) {
      availableByType[row.type_id] = (availableByType[row.type_id] ?? 0) + 1;
    }

    // Check waiver status
    let hasSignedWaiver = false;
    if (waiverDocRes.data) {
      const { data: signature } = await supabase
        .from("document_signatures")
        .select("id")
        .eq("document_id", waiverDocRes.data.id)
        .eq("user_id", user.id)
        .maybeSingle();
      hasSignedWaiver = !!signature;
    }

    const bikeTypes = (typesRes.data ?? []).map((t) => ({
      id: t.id,
      name: t.name,
      description: t.description,
      available: availableByType[t.id] ?? 0,
    }));

    const rental = rentalRes.data
      ? {
          id: rentalRes.data.id,
          status: rentalRes.data.status,
          bikeType: rentalRes.data.bike_type?.name ?? null,
          bikeNumber: rentalRes.data.bike?.bike_id ?? null,
        }
      : null;

    return apiSuccess({ bikeTypes, rental, hasSignedWaiver, year });
  } catch (error) {
    if (error instanceof ApiClientError) return apiError(error.message, error.status, error);
    logError(error, { action: "member/bikes" });
    return apiError("Failed to fetch bike data", 500);
  }
}

/**
 * POST /api/member/bikes
 * Reserves a bike. Validates waiver status and checks for existing active rental.
 */
export async function POST(request: NextRequest) {
  const playaosAuth = globalBackend() === "playaos" ? await authenticatePlayaosApi(request, false) : null;
  if (playaosAuth instanceof Response) return playaosAuth;
  const { user, supabase, error } = playaosAuth
    ? { user: playaosAuth.member, supabase: null, error: null }
    : await getAuthenticatedUser(request);

  if (error || !user || (resolveBackend("bikes") === "legacy" && !supabase)) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const body = await request.json();
    const validated = reserveBikeSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.issues[0].message, 400);
    }

    const { bikeTypeId } = validated.data;
    if (resolveBackend("bikes") === "playaos") {
      const domain = (playaosAuth?.domains ?? getPlayaos(request.headers.get("authorization")?.slice(7) ?? ""))
        .memberBikes;
      return apiSuccess(await domain.reserveFleet(bikeTypeId), 201);
    }
    if (!supabase) return apiError("Unauthorized", 401);
    const year = new Date().getFullYear();

    // Get bike type for deposit amount
    const { data: bikeType, error: typeError } = await supabase
      .from("bike_types")
      .select("deposit_amount")
      .eq("id", bikeTypeId)
      .single();

    if (typeError || !bikeType) {
      return apiError("Bike type not found", 404);
    }

    // Check for existing active rental
    const { data: existingRental } = await supabase
      .from("bike_rentals")
      .select("id")
      .eq("member_id", user.id)
      .eq("year", year)
      .not("status", "in", '("returned","cancelled")')
      .maybeSingle();

    if (existingRental) {
      return apiError("You already have an active bike reservation", 409);
    }

    // Check waiver status
    const { data: waiverDoc } = await supabase
      .from("documents")
      .select("id")
      .eq("document_type", "bike_waiver")
      .eq("is_active", true)
      .maybeSingle();

    let waiverSigned = false;
    let waiverDocId: string | null = null;

    if (waiverDoc) {
      const { data: signature } = await supabase
        .from("document_signatures")
        .select("id")
        .eq("document_id", waiverDoc.id)
        .eq("user_id", user.id)
        .maybeSingle();

      waiverSigned = !!signature;
      waiverDocId = waiverDoc.id;
    }

    // Create rental
    const { data: rental, error: insertError } = await supabase
      .from("bike_rentals")
      .insert({
        member_id: user.id,
        type_id: bikeTypeId,
        year,
        status: waiverSigned ? "pending_payment" : "pending_waiver",
        deposit_amount: bikeType.deposit_amount,
        waiver_signed_at: waiverSigned ? new Date().toISOString() : null,
        waiver_document_id: waiverSigned ? waiverDocId : null,
      })
      .select("id, status")
      .single();

    if (insertError) {
      return apiError("Failed to create reservation", 500);
    }

    return apiSuccess(
      {
        id: rental.id,
        status: rental.status,
        depositAmount: bikeType.deposit_amount,
        waiverSigned,
      },
      201,
    );
  } catch (error) {
    if (error instanceof ApiClientError) return apiError(error.message, error.status, error);
    logError(error, { action: "member/bikes" });
    return apiError("Failed to reserve bike", 500);
  }
}
