import type { NextRequest } from "next/server";

import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/lib/drizzle";
import { checkinLog } from "@/lib/drizzle/schema/schema";

const checkOutSchema = z.object({
  checkinId: z.string().uuid(),
});

/**
 * POST /api/admin/checkin/checkout
 * Checks out a member by setting checked_out_at on their open check-in record.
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
    const validated = checkOutSchema.safeParse(body);
    if (!validated.success) return apiError(validated.error.issues[0].message, 400);

    const { checkinId } = validated.data;
    const orgId = user.orgId;

    // Verify the check-in exists and hasn't been checked out
    const checkin = await db.query.checkinLog.findFirst({
      columns: { id: true, checkedOutAt: true },
      where: and(eq(checkinLog.id, checkinId), eq(checkinLog.orgId, orgId)),
    });

    if (!checkin) return apiError("Check-in record not found", 404);
    if (checkin.checkedOutAt) return apiError("Already checked out", 409);

    const checkedOutAt = new Date().toISOString();
    await db.update(checkinLog).set({ checkedOutAt }).where(eq(checkinLog.id, checkinId));

    return apiSuccess({ success: true, checkedOutAt });
  } catch (err) {
    logError(err, { action: "admin/checkin/checkout" });
    const message = err instanceof Error ? err.message : "Failed to check out member";
    return apiError(message, 500);
  }
}
