import { dbAdmin } from "@playa-os/db/client";
import { commitments } from "@playa-os/db/schema";
import { resolveCampKey } from "@playa-os/portal-infra/embed/camp-key";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";

const embedCommitments = new Hono();

/**
 * GET /api/embed/v1/commitments — active commitment definitions for the camp's
 * current year. Requires X-Camp-Key. Public (definitions are non-sensitive, like
 * the dues widgets in /config) so the anonymous <ApplicationForm> can render +
 * validate them (PLA-682).
 *
 * Year is the calendar year — the apply submission (applications.year), approval, and the
 * member_commitments seeding all key off new Date().getFullYear(), so the defs the form
 * renders MUST resolve to the same year or approval-time validation would skip every value.
 * (System-wide move to the active camp year is tracked separately in PLA-681.)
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

  const year = new Date().getFullYear();

  const rows = await dbAdmin
    .select({
      id: commitments.id,
      name: commitments.name,
      displayName: commitments.displayName,
      description: commitments.description,
      dataType: commitments.dataType,
      minValue: commitments.minValue,
      maxValue: commitments.maxValue,
    })
    .from(commitments)
    .where(and(eq(commitments.orgId, orgId), eq(commitments.year, year), eq(commitments.isActive, true)))
    .orderBy(commitments.displayName);

  c.header("Cache-Control", "public, max-age=60, s-maxage=60, stale-while-revalidate=300");

  return c.json({ commitments: rows });
});

export { embedCommitments };
