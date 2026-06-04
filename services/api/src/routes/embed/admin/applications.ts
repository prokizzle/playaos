import type { NextRequest } from "next/server";

import { db } from "@playa-os/db/client";
import { transitionApplicationForOrg } from "@playa-os/portal-data/applications/transition";
import { APPLICATION_STATUSES } from "@playa-os/portal-data/contracts";
import { authenticateEmbedAdminRequest } from "@playa-os/portal-infra/embed/auth";
import { Hono } from "hono";
import { z } from "zod";

/**
 * Admin embed surface for applications (PLA-702, re-homed from the deleted root
 * route src/app/api/embed/v1/admin/applications/[id]/route.ts — PLA-489). Mounted
 * at /api/embed/v1/admin/applications. Bearer-only admin JWT (no X-Camp-Key — org
 * + role come from the verified claims). CORS via the global middleware in index.ts.
 */
const embedAdminApplications = new Hono();

const transitionSchema = z.object({
  to: z.enum(APPLICATION_STATUSES),
  rejectionReason: z.string().optional(),
});

embedAdminApplications.patch("/:id", async (c) => {
  const auth = await authenticateEmbedAdminRequest(c.req.raw as unknown as NextRequest);
  if (auth.error !== null) {
    return c.json({ error: auth.error, code: "auth" }, auth.status);
  }

  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON", code: "invalid_json" }, 400);
  }

  const parsed = transitionSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid request body", code: "validation" }, 400);
  }

  const result = await transitionApplicationForOrg({
    db,
    orgId: auth.orgId,
    applicationId: c.req.param("id"),
    to: parsed.data.to,
    actorProfileId: auth.profileId,
    rejectionReason: parsed.data.rejectionReason,
  });

  if (!result.ok) {
    const status =
      result.code === "not_found" ? 404 : result.code === "capacity" ? 409 : result.code === "internal" ? 500 : 400;
    return c.json({ error: result.error, code: result.code }, status);
  }

  return c.json({ applicationId: result.value.applicationId, status: result.value.status }, 200);
});

export { embedAdminApplications };
