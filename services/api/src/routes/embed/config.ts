import { dbAdmin } from "@playa-os/db/client";
import { campKeys, campYears, givebutterIntegrations, organizations, orgConfigs } from "@playa-os/db/schema";
import { and, eq, isNull } from "drizzle-orm";
import { Hono } from "hono";

import { loadEmbedDuesWidgets } from "./dues-widgets";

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
  const keyRow = await dbAdmin.query.campKeys.findFirst({
    where: and(eq(campKeys.key, campKey), isNull(campKeys.revokedAt)),
    columns: { orgId: true },
  });
  if (!keyRow) {
    return c.json({ error: "Unknown camp key", code: "not_found" }, 404);
  }

  const [org, config, activeYear, givebutterIntegration] = await Promise.all([
    dbAdmin.query.organizations.findFirst({
      where: eq(organizations.id, keyRow.orgId),
      columns: { name: true, slug: true },
    }),
    dbAdmin.query.orgConfigs.findFirst({
      where: eq(orgConfigs.orgId, keyRow.orgId),
      columns: { featureFlags: true },
    }),
    dbAdmin.query.campYears.findFirst({
      where: and(eq(campYears.orgId, keyRow.orgId), eq(campYears.status, "active")),
      columns: { year: true },
    }),
    dbAdmin.query.givebutterIntegrations.findFirst({
      where: and(eq(givebutterIntegrations.orgId, keyRow.orgId), eq(givebutterIntegrations.isActive, true)),
      columns: { widgetAccountId: true },
    }),
  ]);
  if (!org) {
    return c.json({ error: "Unknown camp key", code: "not_found" }, 404);
  }

  const flags = (config?.featureFlags ?? {}) as Record<string, boolean>;
  const duesEnabled = flags.dues !== false;
  // Active dues Givebutter widgets (per tier) so the <playaos-dues> widget can
  // render tier selection + the right hosted widget. Widget ids are public
  // (already rendered client-side in the portal), so camp-key auth suffices.
  // The scope is the active camp year's sole event, else its annual widgets
  // (ADR-132); with no active camp year there are none. Never the clock year.
  const duesWidgets = duesEnabled ? await loadEmbedDuesWidgets(keyRow.orgId, activeYear?.year ?? null) : [];

  c.header("Cache-Control", "public, max-age=60, s-maxage=60, stale-while-revalidate=300");

  return c.json({
    org: { name: org.name ?? "", slug: org.slug },
    stripe: { publishableKey: null },
    theme: { primaryColor: null, fontFamily: null },
    features: {
      dues: duesEnabled,
      directory: flags.directory !== false,
      apply: flags.apply !== false,
    },
    dues: { accountId: givebutterIntegration?.widgetAccountId ?? null, widgets: duesWidgets },
  });
});

export { embedConfig };
