// @vitest-environment node

/**
 * The annual kitchen_allergy_alerts view keys each row on its camp year, not the database clock
 * (playa-0i3qp.11.16, ADR-132). Two camp years far from today both come back, each under its own
 * year, so a reader that filters on its scope year sees that year's alerts whatever CURRENT_DATE
 * is. Runs only against an isolated local Supabase database: set REQUIRE_KITCHEN_ALLERGY_ALERT_TESTS=1.
 */
import { and, asc, eq } from "drizzle-orm";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { dbAdmin } from "../client";
import { kitchenAllergyAlerts } from "../schema/views";
import { withLegacyAnnualSeed } from "../testing/legacy-annual-seed";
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

const ids = {
  org: randomUUID(),
  otherOrg: randomUUID(),
  peanut: randomUUID(),
  shellfish: randomUUID(),
  attending: randomUUID(),
  notAttending: randomUUID(),
  undecided: randomUUID(),
  noResponse: randomUUID(),
  applicant: randomUUID(),
  noneOnly: randomUUID(),
  epipenOnly: randomUUID(),
};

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
  // Both orgs exist before any case runs, so each case stands alone under -t or --sequence.shuffle.
  beforeAll(async () => {
    await sql().begin(async (tx) => {
      for (const id of [ids.org, ids.otherOrg]) {
        await tx`INSERT INTO public.organizations (id, name, slug) VALUES (${id}, 'Kitchen Camp', ${`kitchen-${id}`})`;
      }
    });
  });

  afterAll(async () => {
    if (!client) return;
    const orgs = [ids.org, ids.otherOrg];
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`DELETE FROM public.member_camp_years WHERE org_id IN ${tx(orgs)}`;
      await tx`DELETE FROM public.event_participations WHERE org_id IN ${tx(orgs)}`;
      await tx`DELETE FROM public.profiles WHERE org_id IN ${tx(orgs)}`;
      await tx`DELETE FROM public.organizations WHERE id IN ${tx(orgs)}`;
    });
    await client.end();
  });

  it("returns each camp year's alerts under that year, whatever the database clock says", async () => {
    await withLegacyAnnualSeed(sql(), async (tx) => {
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status, dietary_restrictions, has_epipen)
        VALUES
          (${ids.peanut}, ${ids.org}, ${ids.peanut.slice(0, 12)}, 'member', 'active', ARRAY['peanut'], true),
          (${ids.shellfish}, ${ids.org}, ${ids.shellfish.slice(0, 12)}, 'member', 'active', ARRAY['shellfish'], false)`;
      await tx`INSERT INTO public.member_camp_years (org_id, user_id, year, arrival_date, attendance_response)
        VALUES
          (${ids.org}, ${ids.peanut}, 2047, '2047-08-24', 'attending'),
          (${ids.org}, ${ids.shellfish}, 2048, '2048-08-22', 'attending')`;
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

  it("counts the annual headcount: attending members only, real restrictions, EpiPen-only included (playa-0i3qp.11.46)", async () => {
    const date = "2049-08-24";
    await withLegacyAnnualSeed(sql(), async (tx) => {
      // [id, role, dietary_restrictions, has_epipen, attendance_response, arrival_date]
      const members: [string, string, string[] | null, boolean, string | null, string][] = [
        [ids.attending, "member", ["peanut", "none", "", "  "], false, "attending", date],
        [ids.notAttending, "member", ["shellfish"], true, "not_attending", date],
        [ids.undecided, "member", ["soy"], true, "undecided", date],
        [ids.noResponse, "admin", ["egg"], true, null, date],
        [ids.applicant, "applicant", ["sesame"], true, "attending", date],
        [ids.noneOnly, "member", ["none"], false, "attending", "2049-08-25"],
        [ids.epipenOnly, "super_admin", null, true, "attending", date],
      ];
      for (const [id, role, dietary, epipen, response, arrival] of members) {
        await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status, dietary_restrictions, has_epipen)
          VALUES (${id}, ${ids.org}, ${id.slice(0, 12)}, ${role}, 'active', ${dietary}, ${epipen})`;
        await tx`INSERT INTO public.member_camp_years (org_id, user_id, year, arrival_date, attendance_response)
          VALUES (${ids.org}, ${id}, 2049, ${arrival}, ${response})`;
      }
    });

    // Only the attending member's peanut counts as a restriction; 'none' and blank answers do not.
    // The EpiPen-only member is in epipen_count but not in the restriction total. Not-attending,
    // undecided, unanswered and applicant rows are not fed, so they are not counted. A member whose
    // only answer is 'none' and who has no EpiPen produces no row for their arrival date.
    await expect(alertsFor(ids.org, 2049)).resolves.toEqual([
      { year: 2049, date, dietaryRestrictions: ["peanut"], epipenCount: 1, totalWithRestrictions: 1 },
    ]);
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
