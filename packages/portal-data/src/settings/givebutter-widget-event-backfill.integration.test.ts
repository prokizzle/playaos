// @vitest-environment node

/**
 * playa-0i3qp.11.95: the widget event backfill (20261110230000) against an isolated local Postgres.
 *
 *   - a legacy widget in a year that one event maps moves to that event, keeping its year;
 *   - a legacy widget whose tier the event already has stays legacy (the event's row wins);
 *   - a year that several events map, or that no event maps, is left alone;
 *   - rerunning the migration moves nothing;
 *   - the event read (getAdminWidgets) then finds the moved widgets.
 *
 * The migration file is replayed on rows seeded after the stack applied it.
 */

import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { getAdminWidgets } from "./givebutter-widgets-admin";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

vi.mock("server-only", () => ({}));

const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_EVENT_QUERY_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_EVENT_QUERY_TESTS=1 only with an isolated local Supabase database");
}
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 2, prepare: false }) : null;

const YEAR = 2041;
const ids = {
  mapped: randomUUID(),
  ambiguous: randomUUID(),
  unmapped: randomUUID(),
  main: randomUUID(),
  regionalA: randomUUID(),
  regionalB: randomUUID(),
};

const MIGRATION = readFileSync(
  new URL("../../../../supabase/migrations/20261110230000_backfill_givebutter_widget_event.sql", import.meta.url),
  "utf8",
);

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

interface WidgetRow {
  widget_id: string;
  event_id: string | null;
  year: number | null;
}

async function widgets(orgId: string) {
  return sql()<WidgetRow[]>`
    SELECT widget_id, event_id, year FROM public.givebutter_widgets
    WHERE org_id = ${orgId} ORDER BY widget_id`;
}

describe.skipIf(!client)("givebutter widget event backfill (playa-0i3qp.11.95)", () => {
  beforeAll(async () => {
    await sql().begin(async (tx) => {
      for (const [org, name] of [
        [ids.mapped, "mapped"],
        [ids.ambiguous, "ambiguous"],
        [ids.unmapped, "unmapped"],
      ] as const) {
        await tx`INSERT INTO public.organizations (id, name, slug)
          VALUES (${org}, ${`Widget backfill ${name}`}, ${`widget-backfill-${name}-${org}`})`;
      }
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone)
        VALUES
          (${ids.main}, ${ids.mapped}, ${`main-${ids.main}`}, 'Main', 'published',
            ${`${YEAR}-08-25`}, ${`${YEAR}-09-02`}, 'UTC'),
          (${ids.regionalA}, ${ids.ambiguous}, ${`a-${ids.regionalA}`}, 'Regional A', 'published',
            ${`${YEAR}-06-01`}, ${`${YEAR}-06-05`}, 'UTC'),
          (${ids.regionalB}, ${ids.ambiguous}, ${`b-${ids.regionalB}`}, 'Regional B', 'published',
            ${`${YEAR}-07-01`}, ${`${YEAR}-07-05`}, 'UTC')`;
      await tx`INSERT INTO public.legacy_camp_year_details (org_id, event_id, source_year, source_status)
        VALUES
          (${ids.mapped}, ${ids.main}, ${YEAR}, 'finalized'),
          (${ids.ambiguous}, ${ids.regionalA}, ${YEAR}, 'finalized'),
          (${ids.ambiguous}, ${ids.regionalB}, ${YEAR}, 'finalized')`;
      await tx`INSERT INTO public.givebutter_widgets (org_id, event_id, year, category, tier_key, widget_id, is_active)
        VALUES
          (${ids.mapped}, NULL, ${YEAR}, 'dues', 'base', 'legacybase', true),
          (${ids.mapped}, NULL, ${YEAR}, 'rv_addon', '30', 'legacyrv', true),
          (${ids.mapped}, NULL, ${YEAR}, 'dues', 'supporter', 'legacysupporter', true),
          (${ids.mapped}, ${ids.main}, NULL, 'dues', 'supporter', 'eventsupporter', true),
          (${ids.mapped}, NULL, ${YEAR + 1}, 'dues', 'base', 'otheryear', true),
          (${ids.ambiguous}, NULL, ${YEAR}, 'dues', 'base', 'ambiguousbase', true),
          (${ids.unmapped}, NULL, ${YEAR}, 'dues', 'base', 'unmappedbase', true)`;
    });

    await sql().unsafe(MIGRATION);
  });

  afterAll(async () => {
    if (!client) return;
    await client`DELETE FROM public.givebutter_widgets WHERE org_id IN ${client([ids.mapped, ids.ambiguous, ids.unmapped])}`;
    await client`DELETE FROM public.legacy_camp_year_details WHERE org_id IN ${client([ids.mapped, ids.ambiguous])}`;
    await client`DELETE FROM public.events WHERE org_id IN ${client([ids.mapped, ids.ambiguous])}`;
    await client`DELETE FROM public.organizations WHERE id IN ${client([ids.mapped, ids.ambiguous, ids.unmapped])}`;
    await client.end();
  });

  it("moves a mapped year's widgets to the event, keeps the year, and skips a tier the event already has", async () => {
    expect(await widgets(ids.mapped)).toEqual([
      { widget_id: "eventsupporter", event_id: ids.main, year: null },
      { widget_id: "legacybase", event_id: ids.main, year: YEAR },
      { widget_id: "legacyrv", event_id: ids.main, year: YEAR },
      { widget_id: "legacysupporter", event_id: null, year: YEAR },
      { widget_id: "otheryear", event_id: null, year: YEAR + 1 },
    ]);
  });

  it("leaves a year that several events map, and a year no event maps", async () => {
    expect(await widgets(ids.ambiguous)).toEqual([{ widget_id: "ambiguousbase", event_id: null, year: YEAR }]);
    expect(await widgets(ids.unmapped)).toEqual([{ widget_id: "unmappedbase", event_id: null, year: YEAR }]);
  });

  it("moves nothing on a rerun", async () => {
    const before = await widgets(ids.mapped);
    await sql().unsafe(MIGRATION);
    expect(await widgets(ids.mapped)).toEqual(before);
  });

  it("lets the event read find the moved widgets", async () => {
    const result = await getAdminWidgets(ids.mapped, { year: YEAR, eventId: ids.main });

    expect(result.widgets.map((w) => w.widgetId).sort()).toEqual(["eventsupporter", "legacybase", "legacyrv"]);
  });
});
