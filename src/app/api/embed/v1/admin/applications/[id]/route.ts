import type { NextRequest } from "next/server";

import { APPLICATION_STATUSES } from "@playa-os/portal-data/contracts";
import { apiError, apiSuccess } from "@playa-os/portal-infra/api/auth";
import { authenticateEmbedAdminRequest } from "@playa-os/portal-infra/embed/auth";
import { embedAdminApiHeaders } from "@playa-os/portal-infra/embed/security";
import { z } from "zod";

import { transitionApplicationForOrg } from "@/lib/applications/transition";

export const dynamic = "force-dynamic";

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: embedAdminApiHeaders() });
}

const transitionSchema = z.object({
  to: z.enum(APPLICATION_STATUSES),
  rejectionReason: z.string().optional(),
});

/**
 * PATCH /api/embed/v1/admin/applications/[id] — admin status transition for
 * external-camp dashboards (PLA-489). Bearer-authenticated admin (Supabase JWT
 * with profile_role admin/super_admin). The full state machine is callable but
 * only valid transitions pass: validation runs server-side via
 * `assertValidTransition` + `canApprove` inside the reused core. Every query is
 * scoped to the JWT-resolved orgId — an application in another org is 404.
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authenticateEmbedAdminRequest(request);
  if (auth.error !== null) {
    return apiError(auth.error, auth.status, embedAdminApiHeaders());
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return apiError("Invalid JSON", 400, embedAdminApiHeaders());
  }

  const parsed = transitionSchema.safeParse(raw);
  if (!parsed.success) {
    return apiError(parsed.error.issues[0]?.message ?? "Invalid request body", 400, embedAdminApiHeaders());
  }

  const { id } = await params;
  const result = await transitionApplicationForOrg({
    orgId: auth.orgId,
    applicationId: id,
    to: parsed.data.to,
    actorProfileId: auth.profileId,
    rejectionReason: parsed.data.rejectionReason,
  });

  if (!result.ok) {
    const status =
      result.code === "not_found"
        ? 404
        : result.code === "invalid_transition"
          ? 400
          : result.code === "capacity"
            ? 409
            : 500;
    return apiError(result.error, status, embedAdminApiHeaders());
  }

  return apiSuccess(
    { applicationId: result.value.applicationId, status: result.value.status },
    200,
    embedAdminApiHeaders(),
  );
}
