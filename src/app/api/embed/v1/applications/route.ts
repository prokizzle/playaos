import type { NextRequest } from "next/server";

import { apiError, apiSuccess } from "@playa-os/portal-infra/api/auth";
import { authenticateEmbedSubmissionRequest } from "@playa-os/portal-infra/embed/auth";
import { embedApiHeaders } from "@playa-os/portal-infra/embed/security";

import { applicationSchema } from "@/app/(app)/(public)/apply/schemas";
import { submitApplicationForOrg } from "@/lib/applications/submit";

export const dynamic = "force-dynamic";

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: embedApiHeaders() });
}

/**
 * POST /api/embed/v1/applications — anonymous applicant submission for external
 * camp sites (PLA-481). Requires X-Camp-Key; no Clerk JWT. Side-effects mirror
 * the internal submitApplication action: create Clerk user, create profile,
 * upsert the application for the current year, dispatch confirmation email and
 * applicant/admin push notifications. Returns 201 with { applicationId, status };
 * no Clerk user IDs or profile internals are leaked to the caller.
 */
export async function POST(request: NextRequest) {
  const auth = await authenticateEmbedSubmissionRequest(request);
  if (auth.error !== null) {
    return apiError(auth.error, auth.status, embedApiHeaders());
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return apiError("Invalid JSON", 400, embedApiHeaders());
  }

  const parsed = applicationSchema.safeParse(raw);
  if (!parsed.success) {
    return apiError(parsed.error.issues[0]?.message ?? "Invalid request body", 400, embedApiHeaders());
  }

  // submitApplicationForOrg has its own outer try/catch and never throws — the
  // route does not need to wrap it. All known failure modes come back via the
  // discriminated { code } error union below. When auth.profileId is non-null
  // (PLA-573 T25 Bearer-authenticated path) submit.ts skips the email-based
  // profile lookup + Clerk-user creation and trusts the verified sub claim.
  const result = await submitApplicationForOrg({
    orgId: auth.orgId,
    data: parsed.data,
    authenticatedProfileId: auth.profileId ?? undefined,
    year: new Date().getFullYear(),
  });

  if (!result.ok) {
    const status =
      result.code === "validation"
        ? 400
        : result.code === "duplicate"
          ? 409
          : result.code === "unauthenticated"
            ? 401
            : 500;
    return apiError(result.error, status, embedApiHeaders());
  }

  return apiSuccess({ applicationId: result.value.applicationId, status: result.value.status }, 201, embedApiHeaders());
}
