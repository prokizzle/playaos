import type { NextRequest } from "next/server";

import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/lib/drizzle";
import { checkinLog, profiles } from "@/lib/drizzle/schema/schema";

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
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", authStatus ?? 401);

  try {
    // Verify admin role
    if (!["admin", "super_admin"].includes(user.role || "")) {
      return apiError("Admin access required", 403);
    }

    const orgId = user.orgId;
    const { searchParams } = new URL(request.url);
    const showHistory = searchParams.get("history") === "true";
    const limit = Math.min(Number.parseInt(searchParams.get("limit") || "50", 10), 200);

    if (showHistory) {
      const data = await db
        .select({
          id: checkinLog.id,
          userId: checkinLog.userId,
          type: checkinLog.type,
          checkedInAt: checkinLog.checkedInAt,
          checkedOutAt: checkinLog.checkedOutAt,
          notes: checkinLog.notes,
          profileName: profiles.name,
          profileEmail: profiles.email,
        })
        .from(checkinLog)
        .leftJoin(profiles, eq(checkinLog.userId, profiles.id))
        .where(eq(checkinLog.orgId, orgId))
        .orderBy(desc(checkinLog.checkedInAt))
        .limit(limit);

      const history = data.map((row) => ({
        id: row.id,
        userId: row.userId,
        name: row.profileName ?? "Unknown",
        email: row.profileEmail ?? "",
        type: row.type,
        checkedInAt: row.checkedInAt,
        checkedOutAt: row.checkedOutAt,
        notes: row.notes,
      }));

      return apiSuccess({ history });
    }

    // Active presence
    const data = await db
      .select({
        id: checkinLog.id,
        userId: checkinLog.userId,
        type: checkinLog.type,
        checkedInAt: checkinLog.checkedInAt,
        notes: checkinLog.notes,
        profileName: profiles.name,
        profileEmail: profiles.email,
      })
      .from(checkinLog)
      .leftJoin(profiles, eq(checkinLog.userId, profiles.id))
      .where(and(eq(checkinLog.orgId, orgId), isNull(checkinLog.checkedOutAt)))
      .orderBy(desc(checkinLog.checkedInAt));

    const presence = data.map((row) => ({
      checkinId: row.id,
      userId: row.userId,
      name: row.profileName ?? "Unknown",
      email: row.profileEmail ?? "",
      type: row.type,
      checkedInAt: row.checkedInAt,
      notes: row.notes,
    }));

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
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", authStatus ?? 401);

  try {
    // Verify admin role
    if (!["admin", "super_admin"].includes(user.role || "")) {
      return apiError("Admin access required", 403);
    }

    const body = await request.json();
    const validated = checkInSchema.safeParse(body);
    if (!validated.success) return apiError(validated.error.issues[0].message, 400);

    const { userId, type, notes } = validated.data;
    const orgId = user.orgId;

    // Check if member is already checked in (has an open check-in without checkout)
    const existing = await db.query.checkinLog.findFirst({
      columns: { id: true },
      where: and(eq(checkinLog.userId, userId), eq(checkinLog.orgId, orgId), isNull(checkinLog.checkedOutAt)),
    });

    if (existing) {
      return apiError("Member is already checked in", 409);
    }

    // Insert check-in record
    const [checkin] = await db
      .insert(checkinLog)
      .values({
        userId,
        type: type || "general",
        notes: notes || null,
        orgId,
      })
      .returning({ id: checkinLog.id, checkedInAt: checkinLog.checkedInAt });

    return apiSuccess({ checkinId: checkin.id, checkedInAt: checkin.checkedInAt }, 201);
  } catch (err) {
    logError(err, { action: "admin/checkin" });
    const message = err instanceof Error ? err.message : "Failed to check in member";
    return apiError(message, 500);
  }
}
