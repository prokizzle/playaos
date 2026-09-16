import type { NextRequest } from "next/server";

import { verifyPlayaOSToken } from "@playa-os/auth";
import { dbAdmin, profiles } from "@playa-os/db";
import { and, eq } from "drizzle-orm";

import { authApiCorsHeaders, oauthJsonResponse } from "../../../../../lib/auth-api-http";

export const dynamic = "force-dynamic";

const corsOptions = { methods: "GET, OPTIONS", allowHeaders: "Authorization" } as const;

export async function OPTIONS(request: NextRequest) {
  return new Response(null, { status: 204, headers: authApiCorsHeaders(request, corsOptions) });
}

export async function GET(request: NextRequest) {
  const cors = authApiCorsHeaders(request, corsOptions);

  const auth = request.headers.get("authorization");
  if (!auth || !/^Bearer\s+/i.test(auth)) {
    return oauthJsonResponse({ error: "missing_bearer" }, 401, cors);
  }
  const token = auth.replace(/^Bearer\s+/i, "").trim();
  if (!token) {
    return oauthJsonResponse({ error: "missing_bearer" }, 401, cors);
  }

  // _unsafe_skip_audience_check is correct for /userinfo: the IdP itself is
  // the verifier and the caller doesn't know which org to expect ahead of time.
  const verified = await verifyPlayaOSToken(token, { _unsafe_skip_audience_check: true });
  if (!verified.ok) {
    return oauthJsonResponse({ error: verified.reason }, 401, cors);
  }

  const row = await dbAdmin.query.profiles.findFirst({
    columns: { id: true, email: true, firstName: true, lastName: true, role: true, orgId: true, status: true },
    where: and(eq(profiles.id, verified.claims.sub), eq(profiles.orgId, verified.claims.org)),
  });
  if (!row) {
    return oauthJsonResponse({ error: "profile_not_found" }, 404, cors);
  }
  if (row.status === "inactive" || row.status === "rejected") {
    return oauthJsonResponse({ error: "profile_inactive" }, 401, cors);
  }

  const name = [row.firstName, row.lastName].filter(Boolean).join(" ").trim() || null;
  return oauthJsonResponse({ id: row.id, email: row.email, name, role: row.role, orgId: row.orgId }, 200, cors);
}
