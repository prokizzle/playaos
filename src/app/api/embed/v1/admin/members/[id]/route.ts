import type { NextRequest } from "next/server";

import { apiError, apiSuccess } from "@playa-os/portal-infra/api/auth";
import { authenticateEmbedAdminRequest } from "@playa-os/portal-infra/embed/auth";
import { embedAdminApiHeaders } from "@playa-os/portal-infra/embed/security";
import { z } from "zod";

import { deactivateMemberForOrg, updateMemberForOrg } from "@/lib/members/admin";

export const dynamic = "force-dynamic";

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: embedAdminApiHeaders() });
}

// PATCH models both partial update and soft-deactivation. `status: "inactive"`
// (the only accepted status) routes to the deactivate path; any other field set
// is a partial profile update. No DELETE / hard-delete is exposed (PLA-489).
const patchSchema = z.object({
  firstName: z.string().min(1).optional(),
  lastName: z.string().min(1).optional(),
  phone: z.string().nullable().optional(),
  status: z.literal("inactive").optional(),
});

/**
 * PATCH /api/embed/v1/admin/members/[id] — admin member update / soft-deactivate
 * for external-camp dashboards (PLA-489). Bearer-authenticated admin. Scoped to
 * the JWT-resolved orgId: a member in another org is 404 (the reused core never
 * acts cross-tenant).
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

  const parsed = patchSchema.safeParse(raw);
  if (!parsed.success) {
    return apiError(parsed.error.issues[0]?.message ?? "Invalid request body", 400, embedAdminApiHeaders());
  }

  const { id } = await params;

  if (parsed.data.status === "inactive") {
    const result = await deactivateMemberForOrg({
      orgId: auth.orgId,
      actorProfileId: auth.profileId,
      profileId: id,
    });
    if (!result.ok) {
      const status = result.code === "not_found" ? 404 : result.code === "validation" ? 400 : 500;
      return apiError(result.error, status, embedAdminApiHeaders());
    }
    return apiSuccess({ profileId: result.value.profileId, status: result.value.status }, 200, embedAdminApiHeaders());
  }

  const result = await updateMemberForOrg({
    orgId: auth.orgId,
    actorProfileId: auth.profileId,
    profileId: id,
    firstName: parsed.data.firstName,
    lastName: parsed.data.lastName,
    phone: parsed.data.phone,
  });
  if (!result.ok) {
    const status = result.code === "not_found" ? 404 : result.code === "validation" ? 400 : 500;
    return apiError(result.error, status, embedAdminApiHeaders());
  }
  return apiSuccess({ profileId: result.value.profileId }, 200, embedAdminApiHeaders());
}
