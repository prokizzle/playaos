import { sql } from "drizzle-orm";
import { check, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/** A deployment must be explicitly marked before demo fixture tools can write to it. */
export const demoEnvironmentMarkers = pgTable(
  "demo_environment_markers",
  {
    projectRef: text("project_ref").primaryKey(),
    environmentName: text("environment_name").notNull(),
    enabledAt: timestamp("enabled_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [check("demo_environment_markers_project_ref_check", sql`${table.projectRef} ~ '^[a-z0-9-]{1,63}$'`)],
).enableRLS();

/** Exact, versioned ownership manifest for one deterministic synthetic fixture set. */
export const demoFixtureManifests = pgTable(
  "demo_fixture_manifests",
  {
    fixtureKey: text("fixture_key").primaryKey(),
    version: text("version").notNull(),
    projectRef: text("project_ref").notNull(),
    ownedIds: jsonb("owned_ids").$type<Record<string, string[]>>().notNull(),
    baseline: jsonb("baseline").$type<Record<string, unknown>>().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    check("demo_fixture_manifests_fixture_key_check", sql`${table.fixtureKey} ~ '^[a-z0-9-]{1,80}$'`),
    check("demo_fixture_manifests_owned_ids_check", sql`jsonb_typeof(${table.ownedIds}) = 'object'`),
    check("demo_fixture_manifests_baseline_check", sql`jsonb_typeof(${table.baseline}) = 'object'`),
  ],
).enableRLS();
