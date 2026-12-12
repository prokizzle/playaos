import type { NextRequest } from "next/server";

import {
  extractBearerToken,
  looksLikeSupabaseJwt,
  supabaseClaimsToOrgContext,
  verifyPlayaOSToken,
  verifySupabaseJwt,
} from "@playa-os/auth";
import { profileInOrgWhere, statusCountsAgainstMemberCap } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema/profiles";
import { and, eq } from "drizzle-orm";

import { resolveCampKey } from "./camp-key";
import { checkAnonymousEmbedRateLimit, checkEmbedRateLimit } from "./rate-limit";

export type EmbedAuthResult =
  | { orgId: string; profileId: string; profileStatus: EmbedProfileStatus; error: null }
  | { orgId: null; profileId: null; error: string; status: 400 | 401 | 429 };

/**
 * The caller's membership status. Auth admits every status except inactive and rejected, so a
 * route that writes member data must check for `active` itself (playa-0i3qp.11.71).
 */
export type EmbedProfileStatus = typeof profiles.$inferSelect.status;

/**
 * Authenticate an embed API request that requires a member identity.
 *
 * Validates:
 * 1. Camp key (X-Camp-Key header) → resolves orgId (cached; avoids per-request DB hit)
 * 2. Rate limit by orgId (60 req/min per org — bounds one org's DB load)
 * 3. Supabase JWT (Authorization: Bearer) → resolves org/profile context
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

  const token = extractBearerToken(request.headers.get("authorization"));
  if (!token) {
    return { orgId: null, profileId: null, error: "Authorization header is required", status: 401 };
  }
  if (!looksLikeSupabaseJwt(token)) {
    return { orgId: null, profileId: null, error: "Invalid or expired token", status: 401 };
  }

  const supabaseResult = await verifySupabaseJwt(token);
  if (!supabaseResult.ok) {
    return { orgId: null, profileId: null, error: "Invalid or expired token", status: 401 };
  }

  const orgContext = supabaseClaimsToOrgContext(supabaseResult.claims);
  if (!orgContext.ok || orgContext.context.orgId !== orgId) {
    return { orgId: null, profileId: null, error: "Invalid or expired token", status: 401 };
  }

  const profile = await dbAdmin.query.profiles.findFirst({
    columns: { id: true, status: true },
    where: profileInOrgWhere(orgContext.context.profileId, orgId, orgContext.context.supabaseUserId),
  });

  if (!profile) {
    return { orgId: null, profileId: null, error: "Member not found in this organization", status: 401 };
  }
  if (profile.status === "inactive" || profile.status === "rejected") {
    return { orgId: null, profileId: null, error: "This membership is no longer active", status: 401 };
  }

  return { orgId, profileId: profile.id, profileStatus: profile.status, error: null };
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
 * rate limit (per-org and per-(org, IP)); does not require a bearer JWT. Returns the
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

export type EmbedAdminAuthResult =
  | {
      orgId: string;
      profileId: string;
      supabaseUserId: string;
      role: "admin" | "super_admin";
      name: string | null;
      error: null;
    }
  | {
      orgId: null;
      profileId: null;
      supabaseUserId: null;
      role: null;
      name: null;
      error: string;
      status: 401 | 403;
    };

/**
 * Authenticate an embed API request that performs an ADMIN WRITE (PLA-489).
 *
 * Unlike {@link authenticateEmbedRequest}, this does not require an X-Camp-Key —
 * the org boundary comes entirely from the verified Supabase JWT claims (the
 * same mechanism the mobile/REST `getAuthenticatedUser` path uses). The bearer
 * token is the sole source of `orgId`; callers MUST scope every DB query and
 * mutation to the returned `orgId`.
 *
 * Validates:
 * 1. Bearer token present + looks like a Supabase JWT → else 401
 * 2. Supabase JWT signature/iss/aud verify → else 401
 * 3. JWT carries org context claims (org_id, profile_id, profile_role) → else 401
 * 4. Profile row still exists in the resolved org (token could predate a deletion) → else 401
 * 5. Profile status counts as a live membership (approved/active) → else 401
 * 6. The profile's DB `role` ∈ {admin, super_admin} → else 403 (the only authorization
 *    gate; the JWT `profile_role` claim is not trusted, it can be stale)
 *
 * Returns the resolved orgId + profileId + supabaseUserId + role on success.
 */
export async function authenticateEmbedAdminRequest(request: NextRequest): Promise<EmbedAdminAuthResult> {
  const failure = (error: string, status: 401 | 403): EmbedAdminAuthResult => ({
    orgId: null,
    profileId: null,
    supabaseUserId: null,
    role: null,
    name: null,
    error,
    status,
  });

  const token = extractBearerToken(request.headers.get("authorization"));
  if (!token) {
    return failure("Authorization header is required", 401);
  }
  if (!looksLikeSupabaseJwt(token)) {
    return failure("Invalid or expired token", 401);
  }

  const supabaseResult = await verifySupabaseJwt(token);
  if (!supabaseResult.ok) {
    return failure("Invalid or expired token", 401);
  }

  const orgContext = supabaseClaimsToOrgContext(supabaseResult.claims);
  if (!orgContext.ok) {
    return failure("Invalid or expired token", 401);
  }

  const orgId = orgContext.context.orgId;
  const profile = await dbAdmin.query.profiles.findFirst({
    columns: { id: true, name: true, status: true, role: true },
    where: profileInOrgWhere(orgContext.context.profileId, orgId, orgContext.context.supabaseUserId),
  });

  if (!profile) {
    return failure("Member not found in this organization", 401);
  }
  // Only an active/approved membership may act as admin: the token hook ignores status, so
  // a pending or waitlisted admin-role profile still receives admin-claim tokens (API-03).
  if (!statusCountsAgainstMemberCap(profile.status ?? "")) {
    return failure("This membership is no longer active", 401);
  }
  // The single authorization gate: the DB role, never the JWT claim, which can be up to an
  // hour stale after a demotion (API-03).
  if (profile.role !== "admin" && profile.role !== "super_admin") {
    return failure("Admin access required", 403);
  }

  return {
    orgId,
    profileId: profile.id,
    supabaseUserId: orgContext.context.supabaseUserId,
    role: profile.role,
    name: profile.name,
    error: null,
  };
}

/** Why a submission request was refused, so a route can forward it without guessing from status. */
export type EmbedSubmissionAuthCode =
  | "missing_camp_key"
  | "invalid_camp_key"
  | "invalid_token"
  | "rate_limited"
  | "profile_not_in_org"
  | "membership_inactive";

export type EmbedSubmissionAuthResult =
  | { orgId: string; profileId: string | null; ip: string; error: null }
  | {
      orgId: null;
      profileId: null;
      ip: null;
      error: string;
      status: 400 | 401 | 429;
      code: EmbedSubmissionAuthCode;
    };

const ANONYMOUS_FAILURE_CODE = {
  400: "missing_camp_key",
  401: "invalid_camp_key",
  429: "rate_limited",
} as const satisfies Record<400 | 401 | 429, EmbedSubmissionAuthCode>;

function submissionFailure(
  error: string,
  status: 400 | 401 | 429,
  code: EmbedSubmissionAuthCode,
): EmbedSubmissionAuthResult {
  return { orgId: null, profileId: null, ip: null, error, status, code };
}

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
  // Case-insensitive scheme match (RFC 9110 §11.1) without regex.
  const headerLower = authHeader?.toLowerCase() ?? "";
  const hasBearer = headerLower.startsWith("bearer ");

  if (authHeader === null) {
    const anon = await authenticateAnonymousEmbedRequest(request);
    if (anon.error !== null) return submissionFailure(anon.error, anon.status, ANONYMOUS_FAILURE_CODE[anon.status]);
    return { orgId: anon.orgId, profileId: null, ip: anon.ip, error: null };
  }

  if (!hasBearer) {
    // Authorization header present but not a valid Bearer scheme — fail closed
    // rather than silently downgrading to the anonymous path.
    return submissionFailure("Invalid Authorization header", 401, "invalid_token");
  }

  const token = authHeader.slice("bearer ".length).trim();

  const campKey = request.headers.get("x-camp-key");
  if (!campKey) {
    return submissionFailure("X-Camp-Key header is required", 400, "missing_camp_key");
  }

  const orgId = await resolveCampKey(campKey);
  if (!orgId) {
    return submissionFailure("Invalid camp key", 401, "invalid_camp_key");
  }

  const ip = extractClientIp(request);
  const verifyResult = await verifyPlayaOSToken(token, { expectedAud: orgId });
  if (!verifyResult.ok) {
    return submissionFailure("Invalid or expired token", 401, "invalid_token");
  }

  // Rate-limit only after JWT verification succeeds — a request with a
  // forged/expired token shouldn't consume bucket capacity (ES256
  // verification is itself bounded work).
  if (!checkAnonymousEmbedRateLimit(orgId, ip)) {
    return submissionFailure("Too many requests", 429, "rate_limited");
  }

  // Defense-in-depth: JWT signature + iss + aud already prove this token was issued
  // by us for this org, but verify the profile still exists and is active.
  const profile = await dbAdmin.query.profiles.findFirst({
    columns: { id: true, status: true },
    where: and(eq(profiles.id, verifyResult.claims.sub), eq(profiles.orgId, orgId)),
  });
  if (!profile) {
    return submissionFailure("Profile not in org", 401, "profile_not_in_org");
  }
  if (profile.status === "inactive" || profile.status === "rejected") {
    return submissionFailure("This membership is no longer active", 401, "membership_inactive");
  }

  return { orgId, profileId: verifyResult.claims.sub, ip, error: null };
}
