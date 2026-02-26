import type { NextRequest } from "next/server";

import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";

const CHECKIN_TYPES = ["placement", "donation", "lnt", "general"] as const;

const checkInSchema = z.object({
  userId: z.string().uuid(),
  type: z.enum(CHECKIN_TYPES).default("general"),
  notes: z.string().max(500).optional().nullable(),
});

/**
 * GET /api/admin/checkin
 * Returns current presence list (checked-in, not yet checked-out) and recent history.
 *
 * Query params:
 *   history - if "true", returns full history instead of just active presence
 *   limit   - max results for history (default 50)
 */
export async function GET(request: NextRequest) {
  const { user, supabase, error } = await getAuthenticatedUser(request);
  if (error || !user || !supabase) return apiError(error || "Unauthorized", 401);

  try {
    // Verify admin role
    const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
    if (!profile || !["admin", "super_admin"].includes(profile.role || "")) {
      return apiError("Admin access required", 403);
    }

    const serviceClient = createServiceClient();
    const { searchParams } = new URL(request.url);
    const showHistory = searchParams.get("history") === "true";
    const limit = Math.min(Number.parseInt(searchParams.get("limit") || "50", 10), 200);

    if (showHistory) {
      const { data, error: queryError } = await serviceClient
        .from("checkin_log")
        .select("id, user_id, type, checked_in_at, checked_out_at, notes, profile:profiles!user_id(id, name, email)")
        .order("checked_in_at", { ascending: false })
        .limit(limit);

      if (queryError) throw queryError;

      const history = (data || []).map((row) => {
        const p = row.profile as { id: string; name: string | null; email: string } | null;
        return {
          id: row.id,
          userId: row.user_id,
          name: p?.name ?? "Unknown",
          email: p?.email ?? "",
          type: row.type,
          checkedInAt: row.checked_in_at,
          checkedOutAt: row.checked_out_at,
          notes: row.notes,
        };
      });

      return apiSuccess({ history });
    }

    // Active presence
    const { data, error: queryError } = await serviceClient
      .from("checkin_log")
      .select("id, user_id, type, checked_in_at, notes, profile:profiles!user_id(id, name, email)")
      .is("checked_out_at", null)
      .order("checked_in_at", { ascending: false });

    if (queryError) throw queryError;

    const presence = (data || []).map((row) => {
      const p = row.profile as { id: string; name: string | null; email: string } | null;
      return {
        checkinId: row.id,
        userId: row.user_id,
        name: p?.name ?? "Unknown",
        email: p?.email ?? "",
        type: row.type,
        checkedInAt: row.checked_in_at,
        notes: row.notes,
      };
    });

    return apiSuccess({ presence });
  } catch (err) {
    logError(err, { action: "admin/checkin" });
    return apiError("Failed to fetch check-in data", 500);
  }
}

/**
 * POST /api/admin/checkin
 * Checks in a member. Records the admin who performed the check-in.
 */
export async function POST(request: NextRequest) {
  const { user, supabase, error } = await getAuthenticatedUser(request);
  if (error || !user || !supabase) return apiError(error || "Unauthorized", 401);

  try {
    // Verify admin role
    const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
    if (!profile || !["admin", "super_admin"].includes(profile.role || "")) {
      return apiError("Admin access required", 403);
    }

    const body = await request.json();
    const validated = checkInSchema.safeParse(body);
    if (!validated.success) return apiError(validated.error.errors[0].message, 400);

    const { userId, type, notes } = validated.data;
    const serviceClient = createServiceClient();

    // Check if member is already checked in (has an open check-in without checkout)
    const { data: existing } = await serviceClient
      .from("checkin_log")
      .select("id")
      .eq("user_id", userId)
      .is("checked_out_at", null)
      .limit(1);

    if (existing && existing.length > 0) {
      return apiError("Member is already checked in", 409);
    }

    // Insert check-in record
    const { data: checkin, error: insertError } = await serviceClient
      .from("checkin_log")
      .insert({
        user_id: userId,
        type: type || "general",
        notes: notes || null,
      })
      .select("id, checked_in_at")
      .single();

    if (insertError || !checkin) throw insertError || new Error("Failed to create check-in");

    return apiSuccess({ checkinId: checkin.id, checkedInAt: checkin.checked_in_at }, 201);
  } catch (err) {
    logError(err, { action: "admin/checkin" });
    const message = err instanceof Error ? err.message : "Failed to check in member";
    return apiError(message, 500);
  }
}
