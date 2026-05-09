import type { NextRequest } from "next/server";

import { verifyToken } from "@clerk/backend";
import { and, eq } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { profiles } from "@/lib/drizzle/schema/schema";

import { resolveCampKey } from "./camp-key";
import { checkEmbedRateLimit } from "./rate-limit";

export type EmbedAuthResult =
  | { orgId: string; profileId: string; error: null }
  | { orgId: null; profileId: null; error: string; status: 400 | 401 | 429 };

/**
 * Authenticate an embed API request that requires a member identity.
 *
 * Validates:
 * 1. Camp key (X-Camp-Key header) → resolves orgId (cached; avoids per-request DB hit)
 * 2. Rate limit by orgId (60 req/min per org — bounds one org's DB load)
 * 3. Clerk JWT (Authorization: Bearer) → resolves clerkUserId
 * 4. Profile in the resolved org
 *
 * Returns the resolved orgId + profileId, or an error descriptor.
 */
export async function authenticateEmbedRequest(request: NextRequest): Promise<EmbedAuthResult> {
  const campKey = request.headers.get("x-camp-key");

  if (!campKey) {
    return { orgId: null, profileId: null, error: "X-Camp-Key header is required", status: 400 };
  }

  const orgId = await resolveCampKey(campKey);
  if (!orgId) {
    return { orgId: null, profileId: null, error: "Invalid camp key", status: 401 };
  }

  if (!checkEmbedRateLimit(orgId)) {
    return { orgId: null, profileId: null, error: "Too many requests", status: 429 };
  }

  const authHeader = request.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return { orgId: null, profileId: null, error: "Authorization header is required", status: 401 };
  }

  const token = authHeader.slice(7);
  let clerkUserId: string;
  try {
    // biome-ignore lint/style/noNonNullAssertion: CLERK_SECRET_KEY is required at startup
    const payload = await verifyToken(token, { secretKey: process.env.CLERK_SECRET_KEY! });
    if (!payload.sub) {
      return { orgId: null, profileId: null, error: "Invalid token", status: 401 };
    }
    clerkUserId = payload.sub;
  } catch {
    return { orgId: null, profileId: null, error: "Invalid or expired token", status: 401 };
  }

  const profile = await db.query.profiles.findFirst({
    columns: { id: true },
    where: and(eq(profiles.clerkUserId, clerkUserId), eq(profiles.orgId, orgId)),
  });

  if (!profile) {
    return { orgId: null, profileId: null, error: "Member not found in this organization", status: 401 };
  }

  return { orgId, profileId: profile.id, error: null };
}
