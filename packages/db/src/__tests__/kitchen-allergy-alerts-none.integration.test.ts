// @vitest-environment node

/**
 * Both kitchen allergy views ignore a 'none' answer in any case or padding, and blank answers
 * (playa-0i3qp.11.47). Before 20261109140000 they compared `value <> 'none'` case-sensitively
 * and before trimming, so 'None' and ' NONE ' counted as restrictions. Runs only against an
 * isolated local Supabase database: set REQUIRE_KITCHEN_ALLERGY_ALERT_TESTS=1.
 */
import { and, eq } from "drizzle-orm";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { dbAdmin } from "../client";
import { eventKitchenAllergyAlerts, kitchenAllergyAlerts } from "../schema/views";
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

const YEAR = 2051;
const DATE = "2051-08-24";
const org = randomUUID();
const event = randomUUID();

/** [dietary_restrictions, has_epipen]: one member each, all attending on DATE. */
const ANSWERS: [string[], boolean][] = [
  [["None"], false],
  [[" NONE "], false],
  [["  "], false],
  [["Peanuts"], false],
  [["none", " Shellfish "], false],
  [[" peanuts "], false],
  [["None"], true],
];
const members = ANSWERS.map(() => randomUUID());

// The two real restrictions, trimmed. 'Peanuts' and ' peanuts ' differ in case, so both spellings
// are listed; the member count is what tells the kitchen how many people to feed around them.
const EXPECTED = {
  dietaryRestrictions: ["Peanuts", "Shellfish", "peanuts"],
  epipenCount: 1,
  totalWithRestrictions: 3,
};

/** The array's order follows the database collation, so compare it sorted. */
function sorted<T extends { dietaryRestrictions: string[] | null }>(rows: T[]): T[] {
  return rows.map((row) => ({ ...row, dietaryRestrictions: [...(row.dietaryRestrictions ?? [])].sort() }));
}

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

describe.skipIf(!client)("kitchen allergy views ignore 'none' and blanks — isolated local Supabase", () => {
  beforeAll(async () => {
    await withLegacyAnnualSeed(sql(), async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug) VALUES (${org}, 'None Camp', ${`none-${org}`})`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone)
        VALUES (${event}, ${org}, 'none-event', 'None Event', 'published', ${DATE}, '2051-08-30', 'UTC')`;
      for (const [index, [dietary, epipen]] of ANSWERS.entries()) {
        const id = members[index];
        await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status, dietary_restrictions, has_epipen)
          VALUES (${id}, ${org}, ${id.slice(0, 12)}, 'member', 'active', ${dietary}, ${epipen})`;
        await tx`INSERT INTO public.member_camp_years (org_id, user_id, year, arrival_date, attendance_response)
          VALUES (${org}, ${id}, ${YEAR}, ${DATE}, 'attending')`;
        // Even members answer for the event; odd ones leave it NULL and fall back to the profile.
        await tx`INSERT INTO public.event_participations
          (org_id, event_id, profile_id, status, attendance_response, arrival_date, departure_date, dietary_restrictions)
          VALUES (${org}, ${event}, ${id}, 'confirmed', 'attending', ${DATE}, '2051-08-30',
            ${index % 2 === 0 ? dietary : null})`;
      }
    });
  });

  afterAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`DELETE FROM public.event_participations WHERE org_id = ${org}`;
      await tx`DELETE FROM public.member_camp_years WHERE org_id = ${org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${org}`;
    });
    await client.end();
  });

  it("the annual view counts only real restrictions, trimmed", async () => {
    const rows = await dbAdmin
      .select({
        dietaryRestrictions: kitchenAllergyAlerts.dietaryRestrictions,
        epipenCount: kitchenAllergyAlerts.epipenCount,
        totalWithRestrictions: kitchenAllergyAlerts.totalWithRestrictions,
      })
      .from(kitchenAllergyAlerts)
      .where(and(eq(kitchenAllergyAlerts.orgId, org), eq(kitchenAllergyAlerts.year, YEAR)));
    expect(sorted(rows)).toEqual([EXPECTED]);
  });

  it("the event view counts only real restrictions, from the event answer or the profile fallback", async () => {
    const rows = await dbAdmin
      .select({
        dietaryRestrictions: eventKitchenAllergyAlerts.dietaryRestrictions,
        epipenCount: eventKitchenAllergyAlerts.epipenCount,
        totalWithRestrictions: eventKitchenAllergyAlerts.totalWithRestrictions,
      })
      .from(eventKitchenAllergyAlerts)
      .where(and(eq(eventKitchenAllergyAlerts.orgId, org), eq(eventKitchenAllergyAlerts.eventId, event)));
    expect(sorted(rows)).toEqual([EXPECTED]);
  });
});
