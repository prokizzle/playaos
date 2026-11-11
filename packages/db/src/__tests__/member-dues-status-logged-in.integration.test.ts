/**
 * Runtime check for 20261104120000_member_dues_status_has_logged_in_supabase_user_id
 * (playa-0i3qp.23).
 *
 * has_user_logged_in() looks up auth.users.id. A profile has its own uuid and links to
 * auth.users through supabase_user_id, so the view must pass that column. The fixture
 * profile ids differ from their Supabase user ids, which is the production shape.
 * The event path (listEventMemberDuesStatus) must agree with the annual view.
 */

import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { dbAdmin } from "../client";
import { listEventMemberDuesStatus } from "../queries/payments";
import { withLegacyAnnualSeed } from "../testing/legacy-annual-seed";
import { randomUUID } from "node:crypto";

const hasRls = !!process.env.DATABASE_URL_RLS;
const SLUG = "org-member-dues-logged-in";
const YEAR = 2032;

describe.skipIf(!hasRls)("member_dues_status.has_logged_in (integration)", () => {
  const signedInAuthId = "c3c3c3c3-0000-4000-8000-000000000001";
  const neverSignedInAuthId = "c3c3c3c3-0000-4000-8000-000000000002";
  const signedInProfileId = randomUUID();
  const neverSignedInProfileId = randomUUID();
  const eventId = randomUUID();
  let orgId: string;

  beforeAll(async () => {
    const rows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO organizations (name, slug) VALUES ('Logged-in status', ${SLUG})
      ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
      RETURNING id
    `);
    orgId = rows[0].id;
    await withLegacyAnnualSeed(dbAdmin, (tx) =>
      tx.execute(sql`
      INSERT INTO camp_years (org_id, year, status) VALUES (${orgId}, ${YEAR}, 'active')
      ON CONFLICT DO NOTHING
    `),
    );
    await dbAdmin.execute(sql`
      INSERT INTO auth.users (id, email, last_sign_in_at) VALUES
        (${signedInAuthId}, 'signed-in+auth@example.com', now()),
        (${neverSignedInAuthId}, 'never-signed-in+auth@example.com', NULL)
      ON CONFLICT (id) DO UPDATE SET last_sign_in_at = EXCLUDED.last_sign_in_at
    `);
    for (const [profileId, authId, label] of [
      [signedInProfileId, signedInAuthId, "signed-in"],
      [neverSignedInProfileId, neverSignedInAuthId, "never-signed-in"],
    ] as const) {
      await dbAdmin.execute(sql`
        INSERT INTO profiles (id, email, referral_code, org_id, supabase_user_id, first_name, last_name, role, status)
        VALUES (${profileId}, ${`${label}@example.com`}, ${`LI${label.length}${YEAR}`}, ${orgId}, ${authId},
          ${label}, 'Test', 'member', 'active')
      `);
    }
    await dbAdmin.execute(sql`
      INSERT INTO events (id, org_id, slug, name) VALUES (${eventId}, ${orgId}, 'logged-in-status', 'Logged-in status')
    `);
    await dbAdmin.execute(sql`
      INSERT INTO event_participations (org_id, event_id, profile_id, status) VALUES
        (${orgId}, ${eventId}, ${signedInProfileId}, 'confirmed'),
        (${orgId}, ${eventId}, ${neverSignedInProfileId}, 'confirmed')
    `);
  });

  afterAll(async () => {
    if (orgId) {
      await dbAdmin.execute(sql`DELETE FROM event_participations WHERE org_id = ${orgId}`);
      await dbAdmin.execute(sql`DELETE FROM events WHERE org_id = ${orgId}`);
      await dbAdmin.execute(sql`DELETE FROM profiles WHERE org_id = ${orgId}`);
      await withLegacyAnnualSeed(dbAdmin, (tx) => tx.execute(sql`DELETE FROM camp_years WHERE org_id = ${orgId}`));
    }
    await dbAdmin.execute(sql`DELETE FROM auth.users WHERE id IN (${signedInAuthId}, ${neverSignedInAuthId})`);
    if (orgId) await dbAdmin.execute(sql`DELETE FROM organizations WHERE id = ${orgId}`);
  });

  it("is true for a member whose Supabase user has signed in, and false otherwise", async () => {
    const rows = await dbAdmin.execute<{ user_id: string; has_logged_in: boolean }>(sql`
      SELECT user_id, has_logged_in FROM public.member_dues_status WHERE org_id = ${orgId}
    `);
    const byProfile = new Map(rows.map((row) => [row.user_id, row.has_logged_in]));

    expect(byProfile.get(signedInProfileId)).toBe(true);
    expect(byProfile.get(neverSignedInProfileId)).toBe(false);
  });

  it("the event dues path reports the same login state", async () => {
    const rows = await listEventMemberDuesStatus(orgId, eventId);
    const byProfile = new Map(rows.map((row) => [row.userId, row.hasLoggedIn]));

    expect(byProfile.get(signedInProfileId)).toBe(true);
    expect(byProfile.get(neverSignedInProfileId)).toBe(false);
  });

  it("stays security_invoker after the view is replaced", async () => {
    const rows = await dbAdmin.execute<{ invoker: boolean }>(sql`
      SELECT coalesce(c.reloptions @> ARRAY['security_invoker=true'], false) AS invoker
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = 'member_dues_status'
    `);
    expect(rows[0]?.invoker).toBe(true);
  });
});
