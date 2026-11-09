// @vitest-environment node

/**
 * The annual kitchen_allergy_alerts view keys each row on its camp year, not the database clock
 * (playa-0i3qp.11.16, ADR-132). Two camp years far from today both come back, each under its own
 * year, so a reader that filters on its scope year sees that year's alerts whatever CURRENT_DATE
 * is. Runs only against an isolated local Supabase database: set REQUIRE_KITCHEN_ALLERGY_ALERT_TESTS=1.
 */
import { and, asc, eq } from "drizzle-orm";
import postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";

import { dbAdmin } from "../client";
import { kitchenAllergyAlerts } from "../schema/views";
import { randomUUID } from "node:crypto";

const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_KITCHEN_ALLERGY_ALERT_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_KITCHEN_ALLERGY_ALERT_TESTS=1 only with an isolated local Supabase database");
}
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 2, prepare: false }) : null;

const ids = { org: randomUUID(), otherOrg: randomUUID(), peanut: randomUUID(), shellfish: randomUUID() };

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

function alertsFor(orgId: string, year: number) {
  return dbAdmin
    .select({
      year: kitchenAllergyAlerts.year,
      date: kitchenAllergyAlerts.date,
      dietaryRestrictions: kitchenAllergyAlerts.dietaryRestrictions,
      epipenCount: kitchenAllergyAlerts.epipenCount,
      totalWithRestrictions: kitchenAllergyAlerts.totalWithRestrictions,
    })
    .from(kitchenAllergyAlerts)
    .where(and(eq(kitchenAllergyAlerts.orgId, orgId), eq(kitchenAllergyAlerts.year, year)))
    .orderBy(asc(kitchenAllergyAlerts.date));
}

describe.skipIf(!client)("kitchen_allergy_alerts camp year — isolated local Supabase", () => {
  afterAll(async () => {
    if (!client) return;
    const orgs = [ids.org, ids.otherOrg];
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.member_camp_years WHERE org_id IN ${tx(orgs)}`;
      await tx`DELETE FROM public.event_participations WHERE org_id IN ${tx(orgs)}`;
      await tx`DELETE FROM public.profiles WHERE org_id IN ${tx(orgs)}`;
      await tx`DELETE FROM public.organizations WHERE id IN ${tx(orgs)}`;
    });
    await client.end();
  });

  it("returns each camp year's alerts under that year, whatever the database clock says", async () => {
    await sql().begin(async (tx) => {
      for (const id of [ids.org, ids.otherOrg]) {
        await tx`INSERT INTO public.organizations (id, name, slug) VALUES (${id}, 'Kitchen Camp', ${`kitchen-${id}`})`;
      }
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status, dietary_restrictions, has_epipen)
        VALUES
          (${ids.peanut}, ${ids.org}, ${ids.peanut.slice(0, 12)}, 'member', 'active', ARRAY['peanut'], true),
          (${ids.shellfish}, ${ids.org}, ${ids.shellfish.slice(0, 12)}, 'member', 'active', ARRAY['shellfish'], false)`;
      await tx`INSERT INTO public.member_camp_years (org_id, user_id, year, arrival_date)
        VALUES
          (${ids.org}, ${ids.peanut}, 2047, '2047-08-24'),
          (${ids.org}, ${ids.shellfish}, 2048, '2048-08-22')`;
    });

    // Neither year is the database's calendar year, so the old CURRENT_DATE join returned nothing.
    await expect(alertsFor(ids.org, 2047)).resolves.toEqual([
      {
        year: 2047,
        date: "2047-08-24",
        dietaryRestrictions: ["peanut"],
        epipenCount: 1,
        totalWithRestrictions: 1,
      },
    ]);
    await expect(alertsFor(ids.org, 2048)).resolves.toEqual([
      {
        year: 2048,
        date: "2048-08-22",
        dietaryRestrictions: ["shellfish"],
        epipenCount: 0,
        totalWithRestrictions: 1,
      },
    ]);
    await expect(alertsFor(ids.otherOrg, 2047)).resolves.toEqual([]);
  });

  it("is security_invoker and readable by service_role only", async () => {
    const [view] = await sql()<{ invoker: boolean }[]>`
      SELECT coalesce(c.reloptions @> ARRAY['security_invoker=true'], false) AS invoker
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = 'kitchen_allergy_alerts'`;
    expect(view?.invoker).toBe(true);
    const grants = await sql()<{ grantee: string }[]>`
      SELECT DISTINCT grantee FROM information_schema.role_table_grants
      WHERE table_schema = 'public' AND table_name = 'kitchen_allergy_alerts' AND grantee <> 'postgres'
      ORDER BY grantee`;
    expect(grants.map((row) => row.grantee)).toEqual(["service_role"]);
  });
});
