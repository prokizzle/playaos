import type { NextRequest } from "next/server";

import { apiError, apiSuccess } from "@playa-os/portal-infra/api/auth";
import { authenticateEmbedSubmissionRequest } from "@playa-os/portal-infra/embed/auth";
import { embedApiHeaders } from "@playa-os/portal-infra/embed/security";
import { and, eq } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { documents } from "@/lib/drizzle/schema/schema";

export const dynamic = "force-dynamic";

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: embedApiHeaders() });
}

/**
 * GET /api/embed/v1/waivers/:orgId/active — returns the active waiver for the
 * org's current camp year. Requires X-Camp-Key.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ orgId: string }> }) {
  const auth = await authenticateEmbedSubmissionRequest(_request);
  if (auth.error !== null) {
    return apiError(auth.error, auth.status, embedApiHeaders());
  }

  const { orgId: pathOrgId } = await params;
  if (pathOrgId !== auth.orgId) {
    return apiError("Camp key does not match requested org", 401, embedApiHeaders());
  }

  const year = new Date().getFullYear();

  const waiver = await db.query.documents.findFirst({
    where: and(
      eq(documents.orgId, auth.orgId),
      eq(documents.documentType, "waiver"),
      eq(documents.isActive, true),
      eq(documents.year, year),
    ),
    columns: {
      id: true,
      version: true,
      name: true,
      year: true,
      content: true,
    },
  });

  if (!waiver) {
    return apiError("no_active_waiver", 404, embedApiHeaders());
  }

  return apiSuccess(waiver, 200, embedApiHeaders());
}
