/**
 * Runtime RLS for the Waffles cutover finance surfaces.
 *
 * - `dues_summary` is security_invoker and has no anon/authenticated grant: before
 *   20261007130009 it was a postgres-owned view granted to both, so PostgREST returned every
 *   org's dues totals.
 * - `discount_codes` SELECT is admin-only (20261007130012): the Waffles import synthesizes one live
 *   single-use code per scholarship, and the old org-wide policy let any member read them.
 */

import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { dbAdmin, dbRls } from "../client";
import { buildRlsToken } from "../rls";
import { randomUUID } from "node:crypto";

const hasRls = !!process.env.DATABASE_URL_RLS;
const SUFFIX = "waffles_finance_rls";

function errorChain(error: unknown): string {
  const messages: string[] = [];
  for (let current = error; current instanceof Error; current = current.cause) messages.push(current.message);
  return messages.join(" | ");
}

describe.skipIf(!hasRls)("dues_summary + discount_codes RLS (integration)", () => {
  const adminUser = "a1a1a1a1-0000-4000-8000-000000000001";
  const readerUser = "a1a1a1a1-0000-4000-8000-000000000002";
  const recipientUser = "a1a1a1a1-0000-4000-8000-000000000003";
  let orgId: string;
  let recipientProfileId: string;
  let discountCodeId: string;
  let scholarshipId: string;

  beforeAll(async () => {
    const orgRows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO organizations (name, slug)
      VALUES ('Waffles finance RLS', ${`org-${SUFFIX}`.replaceAll("_", "-")})
      ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
      RETURNING id
    `);
    orgId = orgRows[0].id;

    const seeds = [
      [adminUser, "admin", "admin"],
      [readerUser, "reader", "member"],
      [recipientUser, "recipient", "member"],
    ] as const;
    for (const [userId, label, role] of seeds) {
      await dbAdmin.execute(sql`
        INSERT INTO auth.users (id, email)
        VALUES (${userId}, ${`${label}+auth+${SUFFIX}@example.com`})
        ON CONFLICT (id) DO NOTHING
      `);
      const rows = await dbAdmin.execute<{ id: string }>(sql`
        INSERT INTO profiles (id, email, referral_code, org_id, supabase_user_id, first_name, last_name, role, status)
        VALUES (
          ${randomUUID()},
          ${`${label}+${SUFFIX}@example.com`},
          ${`WF${label.slice(0, 3).toUpperCase()}${SUFFIX.slice(0, 6)}`},
          ${orgId},
          ${userId},
          ${label},
          'Test',
          ${role},
          'active'
        )
        ON CONFLICT (supabase_user_id, org_id) WHERE supabase_user_id IS NOT NULL
          DO UPDATE SET role = EXCLUDED.role, status = EXCLUDED.status
        RETURNING id
      `);
      if (userId === recipientUser) recipientProfileId = rows[0].id;
    }

    const codeRows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO discount_codes (code, discount_type, discount_value, year, org_id, max_uses)
      VALUES (${`SCHOLAR-${SUFFIX}`}, 'fixed', 250, 2026, ${orgId}, 1)
      -- One code per camp, case-insensitive (discount_codes_org_id_code_key, playa-0i3qp.11.11).
      ON CONFLICT (org_id, upper(code)) DO UPDATE SET max_uses = EXCLUDED.max_uses
      RETURNING id
    `);
    discountCodeId = codeRows[0].id;

    const scholarshipRows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO scholarships (user_id, promo_code, discount_amount, year, org_id, discount_code_id)
      VALUES (${recipientProfileId}, ${`SCHOLAR-${SUFFIX}`}, 250, 2026, ${orgId}, ${discountCodeId})
      RETURNING id
    `);
    scholarshipId = scholarshipRows[0].id;
  });

  afterAll(async () => {
    if (scholarshipId) await dbAdmin.execute(sql`DELETE FROM scholarships WHERE id = ${scholarshipId}`);
    if (discountCodeId) await dbAdmin.execute(sql`DELETE FROM discount_codes WHERE id = ${discountCodeId}`);
    if (orgId) await dbAdmin.execute(sql`DELETE FROM profiles WHERE org_id = ${orgId}`);
    await dbAdmin.execute(sql`DELETE FROM auth.users WHERE id IN (${adminUser}, ${readerUser}, ${recipientUser})`);
    if (orgId) await dbAdmin.execute(sql`DELETE FROM organizations WHERE id = ${orgId}`);
  });

  it("dues_summary is a security_invoker view", async () => {
    const rows = await dbAdmin.execute<{ reloptions: string[] | null }>(sql`
      SELECT c.reloptions FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = 'dues_summary'
    `);
    expect(rows[0]?.reloptions ?? []).toContain("security_invoker=true");
  });

  it.each(["anon", "authenticated"])("%s cannot read dues_summary", async (role) => {
    let error: unknown;
    try {
      await dbAdmin.transaction(async (tx) => {
        await tx.execute(sql.raw(`SET LOCAL ROLE ${role}`));
        await tx.execute(sql`SELECT * FROM public.dues_summary`);
        throw new Error("unexpected success");
      });
    } catch (caught) {
      error = caught;
    }
    expect(errorChain(error)).toContain("permission denied");
  });

  it("an rls_client member session cannot read dues_summary", async () => {
    const token = buildRlsToken({ supabaseUserId: readerUser, orgId });
    await expect(dbRls.rls(token, (tx) => tx.execute(sql`SELECT * FROM public.dues_summary`))).rejects.toSatisfy(
      (e: unknown) => errorChain(e).includes("permission denied"),
    );
  });

  it("a member cannot read another member's scholarship discount code", async () => {
    const token = buildRlsToken({ supabaseUserId: readerUser, orgId });
    const rows = await dbRls.rls(token, (tx) => tx.execute(sql`SELECT id FROM discount_codes WHERE org_id = ${orgId}`));
    expect(rows.length).toBe(0);
  });

  it("the recipient member cannot list discount codes either", async () => {
    const token = buildRlsToken({ supabaseUserId: recipientUser, orgId });
    const rows = await dbRls.rls(token, (tx) =>
      tx.execute(sql`SELECT id FROM discount_codes WHERE id = ${discountCodeId}`),
    );
    expect(rows.length).toBe(0);
  });

  it("an org admin can read the org's discount codes", async () => {
    const token = buildRlsToken({ supabaseUserId: adminUser, orgId });
    const rows = await dbRls.rls(token, (tx) =>
      tx.execute(sql`SELECT id FROM discount_codes WHERE id = ${discountCodeId}`),
    );
    expect(rows.length).toBe(1);
    expect(rows[0]?.id).toBe(discountCodeId);
  });
});
