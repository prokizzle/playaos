import type { NextRequest } from "next/server";

import { verifyToken } from "@clerk/backend";
import { verifyPlayaOSToken } from "@playa-os/auth";
import { and, eq } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { profiles } from "@/lib/drizzle/schema/schema";

import { resolveCampKey } from "./camp-key";
import { checkAnonymousEmbedRateLimit, checkEmbedRateLimit } from "./rate-limit";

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
  // Case-insensitive scheme match (RFC 9110 §11.1) without regex to avoid
  // tripping Sonar's ReDoS heuristic on the `+` quantifier.
  const headerLower = authHeader?.toLowerCase() ?? "";
  const hasBearer = headerLower.startsWith("bearer ");

  if (!authHeader || !hasBearer) {
    return { orgId: null, profileId: null, error: "Authorization header is required", status: 401 };
  }

  const token = authHeader.slice("bearer ".length).trim();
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

export type AnonymousEmbedAuthResult =
  | { orgId: string; ip: string; error: null }
  | { orgId: null; ip: null; error: string; status: 400 | 401 | 429 };

/**
 * Extract the client IP from a request, preferring Vercel's `x-forwarded-for`
 * (first comma-separated entry — Vercel strips client-controlled values) and
 * falling back to `x-real-ip`. Returns the literal "unknown" when no header
 * is set so rate-limit keying is still deterministic.
 */
export function extractClientIp(request: NextRequest): string {
  const forwardedFor = request.headers.get("x-forwarded-for");
  if (forwardedFor) {
    const first = forwardedFor.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "unknown";
}

/**
 * Anonymous variant of {@link authenticateEmbedRequest}: validates X-Camp-Key + dual
 * rate limit (per-org and per-(org, IP)); does not require a Clerk JWT. Returns the
 * resolved orgId + client IP so callers can include the IP in audit logs (PLA-481).
 */
export async function authenticateAnonymousEmbedRequest(request: NextRequest): Promise<AnonymousEmbedAuthResult> {
  const campKey = request.headers.get("x-camp-key");

  if (!campKey) {
    return { orgId: null, ip: null, error: "X-Camp-Key header is required", status: 400 };
  }

  const orgId = await resolveCampKey(campKey);
  if (!orgId) {
    return { orgId: null, ip: null, error: "Invalid camp key", status: 401 };
  }

  const ip = extractClientIp(request);

  if (!checkAnonymousEmbedRateLimit(orgId, ip)) {
    return { orgId: null, ip: null, error: "Too many requests", status: 429 };
  }

  return { orgId, ip, error: null };
}

export type EmbedSubmissionAuthResult =
  | { orgId: string; profileId: string | null; ip: string; error: null }
  | { orgId: null; profileId: null; ip: null; error: string; status: 400 | 401 | 429 };

/**
 * Hybrid authenticator for the embed application-submission endpoint (PLA-573 T25).
 *
 * If `Authorization: Bearer <jwt>` is present, treats it as a PlayaOS IdP token,
 * verifies it against the camp-key-resolved orgId (audience binding), and returns
 * `profileId = claims.sub`. Otherwise falls through to the existing anonymous
 * dual-bucket rate-limited path and returns `profileId = null`.
 *
 * Verification failures on a present-but-invalid Bearer header do NOT fall back
 * to anonymous — we fail closed so a tampered token can't silently become an
 * anonymous-rate-limited submission.
 */
export async function authenticateEmbedSubmissionRequest(request: NextRequest): Promise<EmbedSubmissionAuthResult> {
  const authHeader = request.headers.get("authorization");
  // Case-insensitive scheme match (RFC 9110 §11.1) without regex to avoid
  // tripping Sonar's ReDoS heuristic on the `+` quantifier.
  const headerLower = authHeader?.toLowerCase() ?? "";
  const hasBearer = headerLower.startsWith("bearer ");

  if (authHeader === null) {
    const anon = await authenticateAnonymousEmbedRequest(request);
    if (anon.error !== null) return { ...anon, profileId: null };
    return { orgId: anon.orgId, profileId: null, ip: anon.ip, error: null };
  }

  if (!hasBearer) {
    // Authorization header present but not a valid Bearer scheme — fail closed
    // rather than silently downgrading to the anonymous path.
    return { orgId: null, profileId: null, ip: null, error: "Invalid Authorization header", status: 401 };
  }

  const token = authHeader.slice("bearer ".length).trim();

  const campKey = request.headers.get("x-camp-key");
  if (!campKey) {
    return { orgId: null, profileId: null, ip: null, error: "X-Camp-Key header is required", status: 400 };
  }

  const orgId = await resolveCampKey(campKey);
  if (!orgId) {
    return { orgId: null, profileId: null, ip: null, error: "Invalid camp key", status: 401 };
  }

  const ip = extractClientIp(request);
  const verifyResult = await verifyPlayaOSToken(token, { expectedAud: orgId });
  if (!verifyResult.ok) {
    return { orgId: null, profileId: null, ip: null, error: "Invalid or expired token", status: 401 };
  }

  // Rate-limit only after JWT verification succeeds — a request with a
  // forged/expired token shouldn't consume bucket capacity (ES256
  // verification is itself bounded work).
  if (!checkAnonymousEmbedRateLimit(orgId, ip)) {
    return { orgId: null, profileId: null, ip: null, error: "Too many requests", status: 429 };
  }

  // Defense-in-depth: JWT signature + iss + aud already prove this token was issued
  // by us for this org, but verify the profile still exists in the org in case it
  // was deleted after the token was issued.
  const profile = await db.query.profiles.findFirst({
    columns: { id: true },
    where: and(eq(profiles.id, verifyResult.claims.sub), eq(profiles.orgId, orgId)),
  });
  if (!profile) {
    return { orgId: null, profileId: null, ip: null, error: "Profile not in org", status: 401 };
  }

  return { orgId, profileId: verifyResult.claims.sub, ip, error: null };
}
