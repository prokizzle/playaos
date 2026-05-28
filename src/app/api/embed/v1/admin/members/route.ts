import type { NextRequest } from "next/server";

import { apiError, apiSuccess } from "@playa-os/portal-infra/api/auth";
import { authenticateEmbedAdminRequest } from "@playa-os/portal-infra/embed/auth";
import { embedAdminApiHeaders } from "@playa-os/portal-infra/embed/security";
import { z } from "zod";

import { createMemberForOrg } from "@/lib/members/admin";

export const dynamic = "force-dynamic";

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: embedAdminApiHeaders() });
}

const createSchema = z.object({
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  email: z.string().email(),
  phone: z.string().nullable().optional(),
  role: z.enum(["member", "admin", "super_admin"]).optional(),
  status: z.string().optional(),
});

/**
 * POST /api/embed/v1/admin/members — admin member creation for external-camp
 * dashboards (PLA-489). Bearer-authenticated admin (Supabase JWT with
 * profile_role admin/super_admin). Reuses `createMemberForOrg`, which gates
 * against the org's plan caps, provisions a Supabase auth user, and inserts the
 * org-scoped profile. Scoped to the JWT-resolved orgId.
 */
export async function POST(request: NextRequest) {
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

  const parsed = createSchema.safeParse(raw);
  if (!parsed.success) {
    return apiError(parsed.error.issues[0]?.message ?? "Invalid request body", 400, embedAdminApiHeaders());
  }

  const result = await createMemberForOrg({
    orgId: auth.orgId,
    actorProfileId: auth.profileId,
    firstName: parsed.data.firstName,
    lastName: parsed.data.lastName,
    email: parsed.data.email,
    phone: parsed.data.phone ?? null,
    role: parsed.data.role,
    status: parsed.data.status,
  });

  if (!result.ok) {
    const status =
      result.code === "validation" ? 400 : result.code === "conflict" ? 409 : result.code === "plan_limit" ? 402 : 500;
    return apiError(result.error, status, embedAdminApiHeaders());
  }

  return apiSuccess({ profileId: result.value.profileId }, 201, embedAdminApiHeaders());
}
