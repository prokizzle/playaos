import { dbAdmin } from "@playa-os/db/client";
import {
  campKeys,
  campYears,
  givebutterIntegrations,
  givebutterWidgets,
  organizations,
  orgConfigs,
} from "@playa-os/db/schema";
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
  // Mirror the portal's getActiveCampYear: fall back to the current calendar
  // year when no camp year is marked active, so the embed widget surfaces the
  // same tiers the portal pay-dues page would.
  const year = activeYear?.year ?? new Date().getFullYear();

  // Active dues Givebutter widgets (per tier) so the <playaos-dues> widget can
  // render tier selection + the right hosted widget. Widget ids are public
  // (already rendered client-side in the portal), so camp-key auth suffices.
  // Ordered by tierKey for a stable, deterministic response.
  const duesWidgets = duesEnabled
    ? await dbAdmin
        .select({
          tierKey: givebutterWidgets.tierKey,
          widgetId: givebutterWidgets.widgetId,
          label: givebutterWidgets.label,
        })
        .from(givebutterWidgets)
        .where(
          and(
            eq(givebutterWidgets.orgId, keyRow.orgId),
            eq(givebutterWidgets.category, "dues"),
            eq(givebutterWidgets.isActive, true),
            eq(givebutterWidgets.year, year),
            isNull(givebutterWidgets.eventId),
          ),
        )
        .orderBy(givebutterWidgets.tierKey)
    : [];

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
