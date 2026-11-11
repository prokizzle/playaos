import { dbAdmin } from "@playa-os/db/client";
import { commitments } from "@playa-os/db/schema";
import { definitionScope, effectiveDefinitionsByName } from "@playa-os/portal-data/dues/definition-scope";
import { resolveCampKey } from "@playa-os/portal-infra/embed/camp-key";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";

import { resolveApplicantReadScope } from "./applicant-scope";

const embedCommitments = new Hono();

/**
 * GET /api/embed/v1/commitments — active commitment definitions for the scope the application form
 * submits to. Requires X-Camp-Key. Public (definitions are non-sensitive, like the dues widgets in
 * /config) so the anonymous <ApplicationForm> can render and validate them (PLA-682).
 *
 * The scope is the configured camp year, narrowed by an optional `event_id`, resolved exactly as the
 * application submit resolves it (ADR-132), so approval-time validation sees the same definitions:
 * an event's own definitions plus the reusable org-wide ones (ADR-129), else the year's annual ones.
 * Never the server clock (playa-0i3qp.11.3.20).
 */
embedCommitments.get("/", async (c) => {
  const campKey = c.req.header("x-camp-key");
  if (!campKey) {
    return c.json({ error: "X-Camp-Key header is required", code: "missing_camp_key" }, 400);
  }

  const orgId = await resolveCampKey(campKey);
  if (!orgId) {
    return c.json({ error: "Invalid camp key", code: "invalid_camp_key" }, 401);
  }

  const resolved = await resolveApplicantReadScope(c, orgId);
  if ("response" in resolved) return resolved.response;

  const rows = await dbAdmin
    .select({
      id: commitments.id,
      eventId: commitments.eventId,
      name: commitments.name,
      displayName: commitments.displayName,
      description: commitments.description,
      dataType: commitments.dataType,
      minValue: commitments.minValue,
      maxValue: commitments.maxValue,
    })
    .from(commitments)
    .where(
      and(eq(commitments.orgId, orgId), definitionScope(commitments, resolved.scope), eq(commitments.isActive, true)),
    )
    .orderBy(commitments.displayName);

  c.header("Cache-Control", "public, max-age=60, s-maxage=60, stale-while-revalidate=300");

  return c.json({ commitments: effectiveDefinitionsByName(rows).map(({ eventId: _eventId, ...row }) => row) });
});

export { embedCommitments };
