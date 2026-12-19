/**
 * Runtime check: client roles cannot DML on SELECT-only tables (PLA-1056).
 *
 * Waffles #580 fixed three PERMISSIVE write policies. PlayaOS never had those
 * policies (ADR-013 SELECT-only + dbAdmin writes). This suite locks the
 * PlayaOS-shaped fix: REVOKE INSERT/UPDATE/DELETE/TRUNCATE from anon and
 * authenticated on shift_signups, shelter_assignments, and push_queue.
 *
 * Assert "permission denied" (the REVOKE), not an RLS message — accepting either
 * would let a restored GRANT pass unnoticed when RLS still blocks the write.
 *
 * Requires:
 *   DATABASE_URL      → privileged role (seed + teardown + service writes)
 *   DATABASE_URL_RLS  → restricted `rls_client` role (authenticated subject)
 *
 * Run via `pnpm test:rls`, or with a local stack up:
 *   pnpm --filter @playa-os/db exec vitest run src/__tests__/rls-select-only-writes.integration.test.ts
 */

import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { dbAdmin } from "../client";
import { buildRlsToken, createRlsClient } from "../rls";
import { randomUUID } from "node:crypto";

const hasRls = !!process.env.DATABASE_URL_RLS;
const SUFFIX = "pla1056_sow";

// SUPA-01 adds the money/application tables to the same SELECT-only contract.
const TABLES = [
  "shift_signups",
  "shelter_assignments",
  "push_queue",
  "payments",
  "dues_payments",
  "dues_collections",
  "applications",
] as const;
const TABLE_LIST_SQL = TABLES.map((t) => `'${t}'`).join(", ");
const ROLES = ["anon", "authenticated"] as const;

/** Thrown inside the transaction when the statement was NOT denied, so the tx rolls back. */
const NOT_DENIED = "__pla1056_statement_was_not_denied__";

function errorChain(err: unknown): string {
  const chain: string[] = [];
  for (let e: unknown = err; e instanceof Error; e = (e as { cause?: unknown }).cause) {
    chain.push(e.message);
  }
  return chain.join(" | ");
}

async function denialReason(role: string, query: string): Promise<string> {
  try {
    await dbAdmin.transaction(async (tx) => {
      await tx.execute(sql.raw(`SET LOCAL ROLE ${role}`));
      await tx.execute(sql.raw(query));
      throw new Error(NOT_DENIED);
    });
  } catch (err) {
    const joined = errorChain(err);
    if (joined.includes(NOT_DENIED)) {
      throw new Error(`expected ${role} to be denied, but this succeeded: ${query}`);
    }
    return joined;
  }
  throw new Error(`expected ${role} to be denied, but this succeeded: ${query}`);
}

describe.skipIf(!hasRls)("RLS — SELECT-only tables deny client writes (integration)", () => {
  let orgId: string;
  let profileId: string;
  let shiftId: string;
  let shelterId: string;
  let signupId: string;
  let assignmentId: string;
  let pushQueueId: string;
  const supabaseUserId = "10561056-1056-4056-8056-105610561056";
  const rls = createRlsClient(process.env.DATABASE_URL_RLS!);

  beforeAll(async () => {
    const orgRows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO organizations (name, slug)
      VALUES (
        'PLA-1056 Select-Only Writes Test',
        ${`rls-test-sow-${SUFFIX}`}
      )
      ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
      RETURNING id
    `);
    orgId = orgRows[0].id;

    await dbAdmin.execute(sql`DELETE FROM push_queue WHERE org_id = ${orgId}`);
    await dbAdmin.execute(sql`DELETE FROM shelter_assignments WHERE org_id = ${orgId}`);
    await dbAdmin.execute(sql`DELETE FROM shift_signups WHERE org_id = ${orgId}`);
    await dbAdmin.execute(sql`DELETE FROM shelters WHERE org_id = ${orgId}`);
    await dbAdmin.execute(sql`DELETE FROM shifts WHERE org_id = ${orgId}`);
    await dbAdmin.execute(sql`DELETE FROM shift_types WHERE org_id = ${orgId}`);
    await dbAdmin.execute(sql`DELETE FROM profiles WHERE org_id = ${orgId}`);

    await dbAdmin.execute(sql`
      INSERT INTO auth.users (id, email)
      VALUES (${supabaseUserId}, ${`member+${SUFFIX}@example.com`})
      ON CONFLICT (id) DO NOTHING
    `);

    const requestedId = randomUUID();
    const profileRows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO profiles (
        id, email, referral_code, org_id, supabase_user_id,
        first_name, last_name, role, status
      )
      VALUES (
        ${requestedId},
        ${`member+${SUFFIX}@example.com`},
        ${`P${SUFFIX.slice(0, 10)}`},
        ${orgId},
        ${supabaseUserId},
        'Member',
        'S',
        'member',
        'active'
      )
      ON CONFLICT (supabase_user_id, org_id) WHERE supabase_user_id IS NOT NULL
        DO UPDATE SET first_name = EXCLUDED.first_name, status = 'active'
      RETURNING id
    `);
    profileId = profileRows[0].id;

    const typeRows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO shift_types (org_id, name)
      VALUES (${orgId}, ${`type-${SUFFIX}`})
      RETURNING id
    `);
    const shiftTypeId = typeRows[0].id;

    const shiftRows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO shifts (org_id, shift_type_id, shift_date, year, is_published)
      VALUES (${orgId}, ${shiftTypeId}, '2099-08-01', 2099, true)
      RETURNING id
    `);
    shiftId = shiftRows[0].id;

    const shelterRows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO shelters (org_id, shelter_type, year, name, owner_user_id)
      VALUES (${orgId}, 'tent', 2099, ${`shelter-${SUFFIX}`}, ${profileId})
      RETURNING id
    `);
    shelterId = shelterRows[0].id;

    const signupRows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO shift_signups (org_id, shift_id, user_id, status, role)
      VALUES (${orgId}, ${shiftId}, ${profileId}, 'signed_up', 'volunteer')
      RETURNING id
    `);
    signupId = signupRows[0].id;

    const assignmentRows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO shelter_assignments (org_id, shelter_id, user_id, status)
      VALUES (${orgId}, ${shelterId}, ${profileId}, 'confirmed')
      RETURNING id
    `);
    assignmentId = assignmentRows[0].id;

    const pushRows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO push_queue (
        org_id, user_id, platform, token, title, body, status
      )
      VALUES (
        ${orgId}, ${profileId}, 'ios', ${`token-${SUFFIX}`},
        'title', 'body', 'pending'
      )
      RETURNING id
    `);
    pushQueueId = pushRows[0].id;
  });

  afterAll(async () => {
    await dbAdmin.execute(sql`DELETE FROM push_queue WHERE org_id = ${orgId}`);
    await dbAdmin.execute(sql`DELETE FROM shelter_assignments WHERE org_id = ${orgId}`);
    await dbAdmin.execute(sql`DELETE FROM shift_signups WHERE org_id = ${orgId}`);
    await dbAdmin.execute(sql`DELETE FROM shelters WHERE org_id = ${orgId}`);
    await dbAdmin.execute(sql`DELETE FROM shifts WHERE org_id = ${orgId}`);
    await dbAdmin.execute(sql`DELETE FROM shift_types WHERE org_id = ${orgId}`);
    await dbAdmin.execute(sql`DELETE FROM profiles WHERE org_id = ${orgId}`);
    await dbAdmin.execute(sql`DELETE FROM auth.users WHERE id = ${supabaseUserId}`);
    await dbAdmin.execute(sql`DELETE FROM organizations WHERE id = ${orgId}`);
  });

  it("tables still exist with RLS enabled", async () => {
    const rows = await dbAdmin.execute<{ relname: string; relrowsecurity: boolean }>(sql`
      SELECT relname, relrowsecurity FROM pg_class
      WHERE relname IN (${sql.raw(TABLE_LIST_SQL)})
        AND relkind = 'r'
    `);
    expect(rows.length).toBe(TABLES.length);
    for (const row of rows) {
      expect(row.relrowsecurity, `${row.relname} must have RLS enabled`).toBe(true);
    }
  });

  it("write privileges are revoked from browser roles", async () => {
    const rows = await dbAdmin.execute<{
      table_name: string;
      grantee: string;
      privilege_type: string;
    }>(sql`
      SELECT table_name, grantee, privilege_type
      FROM information_schema.role_table_grants
      WHERE table_schema = 'public'
        AND table_name IN (${sql.raw(TABLE_LIST_SQL)})
        AND grantee IN ('anon', 'authenticated')
        AND privilege_type IN ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE')
    `);
    expect(rows, `unexpected write grants remain: ${JSON.stringify(rows)}`).toEqual([]);
  });

  it("SELECT privilege remains for authenticated", async () => {
    const rows = await dbAdmin.execute<{ table_name: string }>(sql`
      SELECT table_name
      FROM information_schema.role_table_grants
      WHERE table_schema = 'public'
        AND table_name IN (${sql.raw(TABLE_LIST_SQL)})
        AND grantee = 'authenticated'
        AND privilege_type = 'SELECT'
      ORDER BY table_name
    `);
    expect(rows.map((r) => r.table_name)).toEqual([...TABLES].sort());
  });

  it.each(ROLES.flatMap((role) => TABLES.map((table) => [role, table] as const)))(
    "denies %s INSERT on %s via REVOKE",
    async (role, table) => {
      const reason = await denialReason(role, `INSERT INTO public.${table} DEFAULT VALUES`);
      expect(reason, `expected a privilege denial, got: ${reason}`).toMatch(/permission denied/i);
    },
  );

  it.each(ROLES.flatMap((role) => TABLES.map((table) => [role, table] as const)))(
    "denies %s UPDATE on %s via REVOKE",
    async (role, table) => {
      const reason = await denialReason(role, `UPDATE public.${table} SET org_id = org_id`);
      expect(reason, `expected a privilege denial, got: ${reason}`).toMatch(/permission denied/i);
    },
  );

  it.each(ROLES.flatMap((role) => TABLES.map((table) => [role, table] as const)))(
    "denies %s DELETE on %s via REVOKE",
    async (role, table) => {
      const reason = await denialReason(role, `DELETE FROM public.${table}`);
      expect(reason, `expected a privilege denial, got: ${reason}`).toMatch(/permission denied/i);
    },
  );

  it("authenticated session can still SELECT own shift_signup", async () => {
    const token = buildRlsToken({ supabaseUserId, orgId });
    const rows = await rls.rls(token, async (tx) => {
      return tx.execute<{ id: string }>(sql`
        SELECT id FROM shift_signups WHERE id = ${signupId}
      `);
    });
    expect(rows.map((r) => r.id)).toEqual([signupId]);
  });

  it("authenticated session can still SELECT org shelter_assignment", async () => {
    const token = buildRlsToken({ supabaseUserId, orgId });
    const rows = await rls.rls(token, async (tx) => {
      return tx.execute<{ id: string }>(sql`
        SELECT id FROM shelter_assignments WHERE id = ${assignmentId}
      `);
    });
    expect(rows.map((r) => r.id)).toEqual([assignmentId]);
  });

  it("authenticated session can still SELECT org push_queue row", async () => {
    const token = buildRlsToken({ supabaseUserId, orgId });
    const rows = await rls.rls(token, async (tx) => {
      return tx.execute<{ id: string }>(sql`
        SELECT id FROM push_queue WHERE id = ${pushQueueId}
      `);
    });
    expect(rows.map((r) => r.id)).toEqual([pushQueueId]);
  });

  it("dbAdmin can still write (server path unbroken)", async () => {
    const updated = await dbAdmin.execute<{ status: string }>(sql`
      UPDATE shift_signups
      SET status = 'confirmed'
      WHERE id = ${signupId}
      RETURNING status
    `);
    expect(updated[0]?.status).toBe("confirmed");

    const pushed = await dbAdmin.execute<{ status: string }>(sql`
      UPDATE push_queue
      SET status = 'cancelled'
      WHERE id = ${pushQueueId}
      RETURNING status
    `);
    expect(pushed[0]?.status).toBe("cancelled");

    const assigned = await dbAdmin.execute<{ status: string }>(sql`
      UPDATE shelter_assignments
      SET status = 'declined'
      WHERE id = ${assignmentId}
      RETURNING status
    `);
    expect(assigned[0]?.status).toBe("declined");
  });
});
