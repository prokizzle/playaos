/**
 * Integration test: Postgres caps each org at 10 active API keys (trigger
 * api_keys_enforce_active_key_limit, 20261225120000_api_key_rate_limits.sql,
 * ADR-136).
 *
 * Raw SQL only, so it runs against the migration alone: it does not depend on
 * application code. Proves against a real database that 10 keys succeed and the
 * 11th fails with 23514 api_keys_active_key_limit; that revoked and expired keys
 * do not count; that un-revoking, un-expiring or moving a key into a full org
 * fails; that a multi-row insert cannot overshoot; that the cap also holds for
 * a super_admin inserting through dbRls; and that concurrent inserts at 9 let
 * exactly one through (the per-org advisory lock).
 *
 * Requires REQUIRE_RLS_TESTS, DATABASE_URL and DATABASE_URL_RLS pointing at an
 * isolated local Supabase instance (`pnpm test:rls`). Skips cleanly otherwise,
 * so the regular CI unit-test job is unaffected.
 */

import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { dbAdmin, dbRls } from "./client";
import { buildRlsToken } from "./rls";
import { randomUUID } from "node:crypto";

const hasDb = !!process.env.DATABASE_URL && !!process.env.DATABASE_URL_RLS && !!process.env.REQUIRE_RLS_TESTS;

/** The trigger's cap. Kept here, not imported, so this test needs only the migration. */
const MAX_ACTIVE_KEYS = 10;

// Stable slugs so the INSERTs are idempotent across multiple local runs.
const ORG_SLUG = "org-integration-test-active-key-limit";
const OTHER_ORG_SLUG = "org-integration-test-active-key-limit-other";

/** How long a blocked insert must stay pending to count as waiting on the lock. */
const BLOCKED_PROBE_MS = 300;

interface PgError {
  code?: string;
  constraint_name?: string;
  message?: string;
}

function insertKey(orgId: string, name: string) {
  return dbAdmin.execute<{ id: string }>(
    sql`INSERT INTO api_keys (org_id, key_hash, name, scopes) VALUES (${orgId}, ${randomUUID()}, ${name}, '{}') RETURNING id`,
  );
}

async function createKeys(orgId: string, count: number): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < count; i++) {
    const rows = await insertKey(orgId, `limit key ${i}`);
    ids.push(rows[0].id);
  }
  return ids;
}

async function activeKeyCount(orgId: string): Promise<number> {
  const rows = await dbAdmin.execute<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM api_keys
    WHERE org_id = ${orgId} AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now())
  `);
  return Number(rows[0]?.n);
}

/** The Postgres error behind a rejected query, bare or wrapped by Drizzle; throws if it resolved. */
async function pgErrorOf(query: Promise<unknown>): Promise<PgError> {
  const outcome = await query.then(
    () => undefined,
    (e: unknown) => e as { cause?: PgError } & PgError,
  );
  if (!outcome) throw new Error("expected the query to be rejected");
  return outcome.cause ?? outcome;
}

async function expectCapViolation(query: Promise<unknown>): Promise<void> {
  const pg = await pgErrorOf(query);
  expect(pg).toMatchObject({ code: "23514", constraint_name: "api_keys_active_key_limit" });
  expect(pg.message).toContain("api key limit reached");
}

async function upsertOrg(slug: string, name: string): Promise<string> {
  const rows = await dbAdmin.execute<{ id: string }>(sql`
    INSERT INTO organizations (name, slug) VALUES (${name}, ${slug})
    ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
    RETURNING id
  `);
  return rows[0].id;
}

describe.skipIf(!hasDb)("api_keys active-key cap (integration)", () => {
  let orgId: string;
  let otherOrgId: string;
  const superAdminUserId = randomUUID();
  const superAdminProfileId = randomUUID();

  beforeAll(async () => {
    orgId = await upsertOrg(ORG_SLUG, "Integration Test — Active Key Limit (ADR-136)");
    otherOrgId = await upsertOrg(OTHER_ORG_SLUG, "Integration Test — Active Key Limit, other org (ADR-136)");

    await dbAdmin.execute(sql`
      INSERT INTO auth.users (id, email)
      VALUES (${superAdminUserId}, ${`super-admin+${superAdminUserId}@example.com`})
      ON CONFLICT (id) DO NOTHING
    `);
    await dbAdmin.execute(sql`
      INSERT INTO profiles (id, org_id, supabase_user_id, referral_code, role, status, first_name, last_name)
      VALUES (${superAdminProfileId}, ${orgId}, ${superAdminUserId}, ${`akl${superAdminProfileId.slice(0, 8)}`},
              'super_admin', 'active', 'Key', 'Limit')
    `);
  });

  beforeEach(async () => {
    await dbAdmin.execute(sql`DELETE FROM api_keys WHERE org_id IN (${orgId}, ${otherOrgId})`);
  });

  afterAll(async () => {
    if (orgId && otherOrgId) {
      await dbAdmin.execute(sql`DELETE FROM api_keys WHERE org_id IN (${orgId}, ${otherOrgId})`);
    }
    await dbAdmin.execute(sql`DELETE FROM profiles WHERE id = ${superAdminProfileId}`);
    await dbAdmin.execute(sql`DELETE FROM auth.users WHERE id = ${superAdminUserId}`);
    if (orgId) await dbAdmin.execute(sql`DELETE FROM organizations WHERE id = ${orgId}`);
    if (otherOrgId) await dbAdmin.execute(sql`DELETE FROM organizations WHERE id = ${otherOrgId}`);
  });

  it("allows 10 active keys and refuses the 11th with 23514 api_keys_active_key_limit", async () => {
    await createKeys(orgId, MAX_ACTIVE_KEYS);
    expect(await activeKeyCount(orgId)).toBe(MAX_ACTIVE_KEYS);

    await expectCapViolation(insertKey(orgId, "eleventh"));
    expect(await activeKeyCount(orgId)).toBe(MAX_ACTIVE_KEYS);
  });

  it("does not count revoked keys", async () => {
    const ids = await createKeys(orgId, MAX_ACTIVE_KEYS);
    await dbAdmin.execute(sql`UPDATE api_keys SET revoked_at = now() WHERE id = ${ids[0]}`);

    const rows = await insertKey(orgId, "after revoke");
    expect(rows[0].id).toEqual(expect.any(String));
    expect(await activeKeyCount(orgId)).toBe(MAX_ACTIVE_KEYS);
  });

  it("does not count expired keys", async () => {
    const ids = await createKeys(orgId, MAX_ACTIVE_KEYS);
    await dbAdmin.execute(sql`UPDATE api_keys SET expires_at = now() - interval '1 minute' WHERE id = ${ids[0]}`);

    const rows = await insertKey(orgId, "after expiry");
    expect(rows[0].id).toEqual(expect.any(String));
  });

  it("refuses to un-revoke a key when the org is at the cap", async () => {
    const ids = await createKeys(orgId, MAX_ACTIVE_KEYS);
    await dbAdmin.execute(sql`UPDATE api_keys SET revoked_at = now() WHERE id = ${ids[0]}`);
    await insertKey(orgId, "replacement");

    await expectCapViolation(dbAdmin.execute(sql`UPDATE api_keys SET revoked_at = NULL WHERE id = ${ids[0]}`));
    expect(await activeKeyCount(orgId)).toBe(MAX_ACTIVE_KEYS);
  });

  it("refuses to push a past expires_at into the future when the org is at the cap", async () => {
    const ids = await createKeys(orgId, MAX_ACTIVE_KEYS);
    await dbAdmin.execute(sql`UPDATE api_keys SET expires_at = now() - interval '1 minute' WHERE id = ${ids[0]}`);
    await insertKey(orgId, "replacement");

    await expectCapViolation(
      dbAdmin.execute(sql`UPDATE api_keys SET expires_at = now() + interval '1 day' WHERE id = ${ids[0]}`),
    );
    expect(await activeKeyCount(orgId)).toBe(MAX_ACTIVE_KEYS);
  });

  it("refuses to move an active key into a full org by changing org_id", async () => {
    await createKeys(orgId, MAX_ACTIVE_KEYS);
    const [movingId] = await createKeys(otherOrgId, 1);

    await expectCapViolation(dbAdmin.execute(sql`UPDATE api_keys SET org_id = ${orgId} WHERE id = ${movingId}`));
    expect(await activeKeyCount(orgId)).toBe(MAX_ACTIVE_KEYS);
    expect(await activeKeyCount(otherOrgId)).toBe(1);
  });

  it("allows moving an active key into an org below the cap", async () => {
    await createKeys(orgId, MAX_ACTIVE_KEYS - 1);
    const [movingId] = await createKeys(otherOrgId, 1);

    await dbAdmin.execute(sql`UPDATE api_keys SET org_id = ${orgId} WHERE id = ${movingId}`);
    expect(await activeKeyCount(orgId)).toBe(MAX_ACTIVE_KEYS);
    expect(await activeKeyCount(otherOrgId)).toBe(0);
  });

  it("refuses a multi-row INSERT that would cross the cap, inserting none of its rows", async () => {
    await createKeys(orgId, MAX_ACTIVE_KEYS - 1);

    await expectCapViolation(
      dbAdmin.execute(sql`
        INSERT INTO api_keys (org_id, key_hash, name, scopes)
        VALUES (${orgId}, ${randomUUID()}, 'multi 1', '{}'), (${orgId}, ${randomUUID()}, 'multi 2', '{}')
      `),
    );
    expect(await activeKeyCount(orgId)).toBe(MAX_ACTIVE_KEYS - 1);
  });

  it("allows a multi-row INSERT that lands exactly on the cap", async () => {
    await createKeys(orgId, MAX_ACTIVE_KEYS - 2);

    await dbAdmin.execute(sql`
      INSERT INTO api_keys (org_id, key_hash, name, scopes)
      VALUES (${orgId}, ${randomUUID()}, 'multi 1', '{}'), (${orgId}, ${randomUUID()}, 'multi 2', '{}')
    `);
    expect(await activeKeyCount(orgId)).toBe(MAX_ACTIVE_KEYS);
  });

  it("lets an already-active key be renamed, re-scoped or given a later expiry at the cap", async () => {
    const ids = await createKeys(orgId, MAX_ACTIVE_KEYS);

    await dbAdmin.execute(
      sql`UPDATE api_keys SET name = 'renamed', scopes = '{members:read}', revoked_at = NULL WHERE id = ${ids[0]}`,
    );
    await dbAdmin.execute(sql`UPDATE api_keys SET expires_at = now() + interval '1 day' WHERE id = ${ids[1]}`);

    const rows = await dbAdmin.execute<{ name: string; scopes: string[]; future: boolean }>(sql`
      SELECT name, scopes, (expires_at > now()) AS future FROM api_keys WHERE id IN (${ids[0]}, ${ids[1]}) ORDER BY name
    `);
    expect(rows).toEqual([
      { name: "limit key 1", scopes: [], future: true },
      { name: "renamed", scopes: ["members:read"], future: null },
    ]);
    expect(await activeKeyCount(orgId)).toBe(MAX_ACTIVE_KEYS);
  });

  it("enforces the cap for a super_admin inserting through dbRls (authenticated)", async () => {
    const token = buildRlsToken({ supabaseUserId: superAdminUserId, orgId });
    const rlsInsert = (name: string) =>
      dbRls.rls(token, (tx) =>
        tx.execute(
          sql`INSERT INTO api_keys (org_id, key_hash, name, scopes) VALUES (${orgId}, ${randomUUID()}, ${name}, '{}')`,
        ),
      );
    await createKeys(orgId, MAX_ACTIVE_KEYS - 1);

    await rlsInsert("tenth via dbRls");
    expect(await activeKeyCount(orgId)).toBe(MAX_ACTIVE_KEYS);

    await expectCapViolation(rlsInsert("eleventh via dbRls"));
    expect(await activeKeyCount(orgId)).toBe(MAX_ACTIVE_KEYS);
  });

  it("lets exactly one of several concurrent inserts at 9 through", async () => {
    await createKeys(orgId, MAX_ACTIVE_KEYS - 1);

    // dbAdmin's pool has 3 connections, so at most 3 of these run at once; the
    // deterministic interleaving is proven by the next test.
    const results = await Promise.allSettled(Array.from({ length: 5 }, (_, i) => insertKey(orgId, `race ${i}`)));

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(rejected).toHaveLength(4);
    for (const r of rejected) {
      await expectCapViolation(Promise.reject(r.reason));
    }
    expect(await activeKeyCount(orgId)).toBe(MAX_ACTIVE_KEYS);
  });

  it("makes a second insert wait for the first transaction, then refuses it", async () => {
    await createKeys(orgId, MAX_ACTIVE_KEYS - 1);

    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let signalInserted!: () => void;
    const inserted = new Promise<void>((resolve) => {
      signalInserted = resolve;
    });

    // Transaction A inserts the 10th key and holds the per-org lock until released.
    const first = dbAdmin.transaction(async (tx) => {
      await tx.execute(
        sql`INSERT INTO api_keys (org_id, key_hash, name, scopes) VALUES (${orgId}, ${randomUUID()}, 'tx A', '{}')`,
      );
      signalInserted();
      await gate;
    });
    await inserted;

    // B sees 9 committed keys, so without the lock it would pass. It must block.
    let secondSettled = false;
    const second = insertKey(orgId, "tx B").finally(() => {
      secondSettled = true;
    });
    await new Promise((resolve) => setTimeout(resolve, BLOCKED_PROBE_MS));
    expect(secondSettled).toBe(false);

    release();
    await first;
    await expectCapViolation(second);
    expect(await activeKeyCount(orgId)).toBe(MAX_ACTIVE_KEYS);
  });
});
