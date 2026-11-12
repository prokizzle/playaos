/**
 * Runtime check for 20261112150000_member_dues_status_annual_shelters (playa-0i3qp.11.123).
 *
 * 20261111210000 made member_dues_status count only annual dues lines (dp.event_id IS NULL), but its
 * shelter aggregate still counted every RV shelter stamped with the active year, an event's included.
 * A member whose only RV shelter belongs to an event read as owning an annual RV shelter, so the
 * annual RV dues badge and gate asked them for RV dues. Now owns_rv_shelter and rv_amperage count
 * event-less shelters only, and the replace keeps the view's options and grants.
 */

import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { dbAdmin } from "../client";
import { withLegacyAnnualSeed } from "../testing/legacy-annual-seed";
import { randomUUID } from "node:crypto";

const hasRls = !!process.env.DATABASE_URL_RLS;
const YEAR = 2045;

describe.skipIf(!hasRls)("member_dues_status counts only event-less RV shelters (integration)", () => {
  const orgId = randomUUID();
  const burn = randomUUID();
  /** Owns an RV shelter only in the year's event. */
  const eventOwner = randomUUID();
  /** Owns the year's event-less RV shelter. */
  const annualOwner = randomUUID();

  beforeAll(async () => {
    await dbAdmin.execute(sql`
      INSERT INTO organizations (id, name, slug)
      VALUES (${orgId}, 'Annual RV shelters', ${`annual-rv-shelters-${orgId}`})
    `);
    await withLegacyAnnualSeed(dbAdmin, (tx) =>
      tx.execute(sql`INSERT INTO camp_years (org_id, year, status) VALUES (${orgId}, ${YEAR}, 'active')`),
    );
    await dbAdmin.execute(sql`
      INSERT INTO events (id, org_id, slug, name, start_date)
      VALUES (${burn}, ${orgId}, ${`burn-${burn}`}, 'Burn', ${`${YEAR}-08-30`})
    `);
    for (const [id, name] of [
      [eventOwner, "Event"],
      [annualOwner, "Annual"],
    ] as const) {
      await dbAdmin.execute(sql`
        INSERT INTO profiles (id, org_id, referral_code, role, status, first_name, last_name)
        VALUES (${id}, ${orgId}, ${id.slice(0, 12)}, 'member', 'active', ${name}, 'Owner')
      `);
    }
    // An event shelter's owner must take part in that event (shelters_owner_participant_same_event_fkey).
    await dbAdmin.execute(sql`
      INSERT INTO event_participations (org_id, event_id, profile_id, status)
      VALUES (${orgId}, ${burn}, ${eventOwner}, 'confirmed')
    `);
    // Both stamped with the active year; only the event-less one is the annual row's (ADR-132).
    await dbAdmin.execute(sql`
      INSERT INTO shelters (org_id, event_id, shelter_type, year, owner_user_id, rv_amperage) VALUES
        (${orgId}, ${burn}, 'rv', ${YEAR}, ${eventOwner}, 50),
        (${orgId}, NULL, 'rv', ${YEAR}, ${annualOwner}, 30)
    `);
  });

  afterAll(async () => {
    await dbAdmin.execute(sql`DELETE FROM shelters WHERE org_id = ${orgId}`);
    await dbAdmin.execute(sql`DELETE FROM event_participations WHERE org_id = ${orgId}`);
    await dbAdmin.execute(sql`DELETE FROM events WHERE org_id = ${orgId}`);
    await dbAdmin.execute(sql`DELETE FROM profiles WHERE org_id = ${orgId}`);
    await withLegacyAnnualSeed(dbAdmin, (tx) => tx.execute(sql`DELETE FROM camp_years WHERE org_id = ${orgId}`));
    await dbAdmin.execute(sql`DELETE FROM organizations WHERE id = ${orgId}`);
  });

  it("does not count an event's RV shelter stamped with the active year", async () => {
    const rows = await dbAdmin.execute<{ user_id: string; owns: boolean; amperage: number | null }>(sql`
      SELECT user_id, owns_rv_shelter AS owns, rv_amperage AS amperage
      FROM public.member_dues_status WHERE org_id = ${orgId}
    `);
    const byUser = Object.fromEntries([...rows].map(({ user_id, ...rest }) => [user_id, rest]));
    expect(byUser).toEqual({
      [eventOwner]: { owns: false, amperage: null },
      [annualOwner]: { owns: true, amperage: 30 },
    });
  });

  it("stays security_invoker after the replace", async () => {
    const [row] = await dbAdmin.execute<{ invoker: boolean }>(sql`
      SELECT coalesce(c.reloptions @> ARRAY['security_invoker=true'], false) AS invoker
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = 'member_dues_status'
    `);
    expect(row?.invoker).toBe(true);
  });

  it("grants no browser role any privilege on the view", async () => {
    const rows = await dbAdmin.execute<{ grantee: string }>(sql`
      SELECT grantee FROM information_schema.role_table_grants
      WHERE table_schema = 'public' AND table_name = 'member_dues_status'
        AND grantee IN ('anon', 'authenticated', 'rls_client')
    `);
    expect([...rows].map((row) => row.grantee)).toEqual([]);
  });
});
