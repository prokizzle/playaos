import type { NextRequest } from "next/server";

import { apiError, apiSuccess } from "@playa-os/portal-infra/api/auth";
import { authenticateEmbedRequest } from "@playa-os/portal-infra/embed/auth";
import { embedApiHeaders } from "@playa-os/portal-infra/embed/security";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { memberDuesStatus } from "@/lib/drizzle/schema/schema";

export const dynamic = "force-dynamic";

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: embedApiHeaders() });
}

/**
 * GET /api/embed/v1/dues/status
 *
 * Authenticated — requires X-Camp-Key + Authorization: Bearer <clerk-jwt>.
 * Returns the authenticated member's dues status for the current camp year.
 */
export async function GET(request: NextRequest) {
  const auth = await authenticateEmbedRequest(request);
  if (auth.error !== null) {
    return apiError(auth.error, auth.status, embedApiHeaders());
  }

  const { orgId, profileId } = auth;
  const year = new Date().getFullYear();

  try {
    const [row] = await db
      .select({
        hasPaidBaseDues: memberDuesStatus.hasPaidBaseDues,
        hasPaidRvDues: memberDuesStatus.hasPaidRvDues,
        totalPaid: memberDuesStatus.totalPaid,
      })
      .from(memberDuesStatus)
      .where(
        and(eq(memberDuesStatus.userId, profileId), eq(memberDuesStatus.orgId, orgId), eq(memberDuesStatus.year, year)),
      )
      .limit(1);

    return apiSuccess(
      {
        paid: row?.hasPaidBaseDues ?? false,
        hasPaidRvDues: row?.hasPaidRvDues ?? false,
        totalPaid: row ? Number(row.totalPaid ?? 0) : 0,
        year,
      },
      200,
      embedApiHeaders(),
    );
  } catch (err) {
    logError(err, { action: "embed/v1/dues/status" });
    return apiError("Internal server error", 500, embedApiHeaders());
  }
}
