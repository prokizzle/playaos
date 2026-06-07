import { db } from "@playa-os/db/client";
import { campKeys, organizations, orgConfigs } from "@playa-os/db/schema";
import { and, eq, isNull } from "drizzle-orm";
import { Hono } from "hono";

/**
 * Public config endpoint — no auth required.
 *
 * GET /api/embed/v1/config?camp_key=pk_live_xxx
 *
 * Returns org name, slug, and feature flags. Stripe publishable key and
 * theme fields are reserved for future use (return null today).
 * Returns 404 for unknown or revoked keys.
 */
const embedConfig = new Hono();

embedConfig.get("/", async (c) => {
  const campKey = c.req.query("camp_key");

  if (!campKey || typeof campKey !== "string" || !campKey.startsWith("pk_live_")) {
    return c.json({ error: "Missing or invalid camp_key parameter", code: "invalid_key" }, 400);
  }

  // Look up active (non-revoked) camp key → org mapping.
  const keyRow = await db.query.campKeys.findFirst({
    where: and(eq(campKeys.key, campKey), isNull(campKeys.revokedAt)),
    columns: { orgId: true },
  });
  if (!keyRow) {
    return c.json({ error: "Unknown camp key", code: "not_found" }, 404);
  }

  const [org, config] = await Promise.all([
    db.query.organizations.findFirst({
      where: eq(organizations.id, keyRow.orgId),
      columns: { name: true, slug: true },
    }),
    db.query.orgConfigs.findFirst({
      where: eq(orgConfigs.orgId, keyRow.orgId),
      columns: { featureFlags: true },
    }),
  ]);
  if (!org) {
    return c.json({ error: "Unknown camp key", code: "not_found" }, 404);
  }

  const flags = (config?.featureFlags ?? {}) as Record<string, boolean>;

  c.header("Cache-Control", "public, max-age=60, s-maxage=60, stale-while-revalidate=300");

  return c.json({
    org: { name: org.name ?? "", slug: org.slug },
    stripe: { publishableKey: null },
    theme: { primaryColor: null, fontFamily: null },
    features: {
      dues: flags.dues !== false,
      directory: flags.directory !== false,
      apply: flags.apply !== false,
    },
  });
});

export { embedConfig };
