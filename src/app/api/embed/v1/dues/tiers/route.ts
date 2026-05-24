import type { NextRequest } from "next/server";

import { apiError, apiSuccess } from "@playa-os/portal-infra/api/auth";
import { resolveCampKey } from "@playa-os/portal-infra/embed/camp-key";
import { checkEmbedRateLimit } from "@playa-os/portal-infra/embed/rate-limit";
import { embedApiHeaders } from "@playa-os/portal-infra/embed/security";
import { and, asc, eq } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { feeTiers } from "@/lib/drizzle/schema/schema";

export const dynamic = "force-dynamic";

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: embedApiHeaders() });
}

/**
 * GET /api/embed/v1/dues/tiers?camp_key=pk_live_xxx
 *
 * Public — no member auth required. Returns active dues tiers for the camp
 * so an unauthenticated visitor can browse amounts before signing in.
 *
 * Excludes RV add-on tiers (rv_30amp, rv_50amp) — those are not selectable
 * during the embed payment flow.
 */
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const campKey = url.searchParams.get("camp_key") ?? request.headers.get("x-camp-key");

  if (!campKey) {
    return apiError("camp_key is required", 400, embedApiHeaders());
  }

  const orgId = await resolveCampKey(campKey);
  if (!orgId) {
    return apiError("Invalid camp key", 401, embedApiHeaders());
  }

  if (!checkEmbedRateLimit(orgId)) {
    return apiError("Too many requests", 429, embedApiHeaders());
  }

  const year = new Date().getFullYear();
  const RV_TIER_NAMES = ["rv_30amp", "rv_50amp"];

  const rows = await db.query.feeTiers.findMany({
    columns: { name: true, displayName: true, amount: true, description: true, guideline: true },
    where: and(eq(feeTiers.orgId, orgId), eq(feeTiers.year, year), eq(feeTiers.isActive, true)),
    orderBy: [asc(feeTiers.amount)],
  });

  const tiers = rows
    .filter((r) => !RV_TIER_NAMES.includes(r.name))
    .map((r) => ({
      id: r.name,
      name: r.displayName ?? r.name,
      amount: Number(r.amount),
      description: r.description ?? "",
      guideline: r.guideline ?? "",
    }));

  return apiSuccess({ tiers, year }, 200, embedApiHeaders());
}
