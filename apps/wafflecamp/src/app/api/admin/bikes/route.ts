import type { NextRequest } from "next/server";

import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { globalBackend } from "@/lib/playaos/flag";
import { legacyMobileHostRequired } from "@/lib/playaos/mobile-host-response";
import { ADMIN_LEVEL_ROLES, hasProfileRole } from "@/lib/queries";
import { createServiceClient } from "@/lib/supabase/server";

const addBikeSchema = z.object({
  bikeId: z.string().min(1).max(20),
  typeId: z.string().uuid(),
  notes: z.string().max(500).optional().nullable(),
});

/**
 * GET /api/admin/bikes
 * Returns fleet status: all bikes with their type and current rental info.
 */
export async function GET(request: NextRequest) {
  if (globalBackend() === "playaos") {
    const auth = await authenticatePlayaosApi(request, true);
    if (auth instanceof Response) return auth;
    return legacyMobileHostRequired();
  }
  const { user, supabase, error } = await getAuthenticatedUser(request);
  if (error || !user || !supabase) return apiError(error || "Unauthorized", 401);

  try {
    const isAdmin = await hasProfileRole(supabase, user.id, ADMIN_LEVEL_ROLES);
    if (!isAdmin) return apiError("Admin access required", 403);

    const serviceClient = createServiceClient();

    const [inventoryRes, typesRes, rentalsRes] = await Promise.all([
      serviceClient
        .from("bike_inventory")
        .select("id, bike_id, type_id, status, current_renter_id, notes, created_at, updated_at")
        .eq("ownership_type", "camp_owned")
        .order("bike_id"),
      serviceClient.from("bike_types").select("id, name, description, daily_rate, deposit_amount, is_active"),
      serviceClient
        .from("bike_rentals")
        .select("id, member_id, bike_id, type_id, status, checked_out_at, member:profiles!member_id(id, name, email)")
        .not("status", "in", '("returned","cancelled")')
        .eq("year", new Date().getFullYear()),
    ]);

    if (inventoryRes.error) throw inventoryRes.error;
    if (typesRes.error) throw typesRes.error;
    if (rentalsRes.error) throw rentalsRes.error;

    const typeMap = new Map((typesRes.data || []).map((t) => [t.id, t]));

    const fleet = (inventoryRes.data || []).map((bike) => {
      const bikeType = typeMap.get(bike.type_id);
      return {
        id: bike.id,
        bikeId: bike.bike_id,
        typeId: bike.type_id,
        typeName: bikeType?.name || "Unknown",
        status: bike.status,
        currentRenterId: bike.current_renter_id,
        notes: bike.notes,
        createdAt: bike.created_at,
        updatedAt: bike.updated_at,
      };
    });

    const activeRentals = (rentalsRes.data || []).map((r) => {
      const member = r.member as { id: string; name: string | null; email: string } | null;
      return {
        id: r.id,
        memberId: r.member_id,
        memberName: member?.name ?? "Unknown",
        memberEmail: member?.email ?? "",
        bikeId: r.bike_id,
        typeId: r.type_id,
        status: r.status,
        checkedOutAt: r.checked_out_at,
      };
    });

    const summary = fleet.reduce(
      (acc, b) => {
        acc.total++;
        if (b.status === "available") acc.available++;
        else if (b.status === "rented") acc.rented++;
        else if (b.status === "maintenance") acc.maintenance++;
        else if (b.status === "retired") acc.retired++;
        return acc;
      },
      { total: 0, available: 0, rented: 0, maintenance: 0, retired: 0 },
    );

    return apiSuccess({
      fleet,
      activeRentals,
      bikeTypes: typesRes.data || [],
      summary,
    });
  } catch (err) {
    logError(err, { action: "admin/bikes" });
    return apiError("Failed to fetch fleet status", 500);
  }
}

/**
 * POST /api/admin/bikes
 * Adds a new bike to the fleet inventory.
 */
export async function POST(request: NextRequest) {
  if (globalBackend() === "playaos") {
    const auth = await authenticatePlayaosApi(request, true);
    if (auth instanceof Response) return auth;
    return legacyMobileHostRequired();
  }
  const { user, supabase, error } = await getAuthenticatedUser(request);
  if (error || !user || !supabase) return apiError(error || "Unauthorized", 401);

  try {
    const isAdmin = await hasProfileRole(supabase, user.id, ADMIN_LEVEL_ROLES);
    if (!isAdmin) return apiError("Admin access required", 403);

    const body = await request.json();
    const validated = addBikeSchema.safeParse(body);
    if (!validated.success) return apiError(validated.error.issues[0].message, 400);

    const { bikeId, typeId, notes } = validated.data;
    const serviceClient = createServiceClient();

    const { data: bike, error: insertError } = await serviceClient
      .from("bike_inventory")
      .insert({
        bike_id: bikeId,
        type_id: typeId,
        notes: notes || null,
      })
      .select("id, bike_id")
      .single();

    if (insertError || !bike) {
      if (insertError?.code === "23505") {
        return apiError("A bike with this ID already exists", 409);
      }
      throw insertError || new Error("Failed to add bike");
    }

    return apiSuccess({ id: bike.id, bikeId: bike.bike_id }, 201);
  } catch (err) {
    logError(err, { action: "admin/bikes" });
    const message = err instanceof Error ? err.message : "Failed to add bike";
    return apiError(message, 500);
  }
}
