/**
 * Integration test: marketplace listings grants are defence-in-depth (PLA-1000).
 *
 * WHY THIS IS NOT A STATIC AUDIT: the original migration used `REVOKE SELECT` + a
 * column `GRANT SELECT`, which left INSERT/UPDATE/DELETE intact. Reading the SQL
 * for "REVOKE SELECT" looks correct; only evaluating the privileges proves whether
 * anon can still write when RLS is the sole control.
 *
 * Mirrors `bm-reference-rls.integration.test.ts` (PLA-989): `SET LOCAL ROLE` inside a
 * transaction exercises grants as the publishable-key roles would hit them.
 *
 * Run via `pnpm test:rls`, or with a local stack up:
 *   pnpm --filter @playa-os/db exec vitest run src/__tests__/listings-grants.integration.test.ts
 */

import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { dbAdmin } from "../client";
import { randomUUID } from "node:crypto";

const hasDb = !!process.env.DATABASE_URL;

const SECRET_EMAIL = "leaked-if-you-can-read-this@example.com";

async function asRole(role: "anon" | "authenticated", query: string) {
  return dbAdmin.transaction(async (tx) => {
    await tx.execute(sql.raw(`SET LOCAL ROLE ${role}`));
    return tx.execute(sql.raw(query));
  });
}

/** Thrown inside the transaction when the statement was NOT denied, so the tx rolls back. */
const NOT_DENIED = "__pla1000_statement_was_not_denied__";

/**
 * Returns the full error chain, so the REASON for a denial can be asserted.
 *
 * The unexpected-success path throws from INSIDE the transaction rather than after it.
 * Routing through `asRole` would let the transaction commit first, so a regression that
 * permitted one of these writes would both fail the test AND leave the mutation behind,
 * making later tests flaky. Mirrors `infra-tables-rls.integration.test.ts` (PLA-998).
 */
async function expectDenied(role: "anon" | "authenticated", query: string): Promise<string> {
  try {
    await dbAdmin.transaction(async (tx) => {
      await tx.execute(sql.raw(`SET LOCAL ROLE ${role}`));
      await tx.execute(sql.raw(query));
      throw new Error(NOT_DENIED);
    });
  } catch (err) {
    const chain: string[] = [];
    for (let e: unknown = err; e instanceof Error; e = (e as { cause?: unknown }).cause) {
      chain.push(e.message);
    }
    const joined = chain.join(" | ");
    if (joined.includes(NOT_DENIED)) {
      throw new Error(`expected ${role} to be denied, but the statement succeeded: ${query}`);
    }
    return joined;
  }
  throw new Error(`expected ${role} to be denied, but the statement succeeded: ${query}`);
}

describe.skipIf(!hasDb)("listings grants — public read, no public write (integration)", () => {
  let listingId: string;
  let ownerId: string;

  beforeAll(async () => {
    // Seed auth.users → global_accounts → public listing as the privileged role.
    // global_accounts.id is FK-constrained to auth.users.id.
    ownerId = randomUUID();
    await dbAdmin.execute(sql`
      INSERT INTO auth.users (id, email)
      VALUES (${ownerId}, ${`pla1000+${ownerId.slice(0, 8)}@example.com`})
      ON CONFLICT (id) DO NOTHING
    `);
    await dbAdmin.execute(sql`
      INSERT INTO public.global_accounts (id, email)
      VALUES (${ownerId}, ${`pla1000+${ownerId.slice(0, 8)}@example.com`})
      ON CONFLICT (id) DO NOTHING
    `);

    const listingRows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO public.listings (
        user_id, category, title, body, reply_email, status, scope
      ) VALUES (
        ${ownerId}, 'rides', 'PLA-1000 Test Ride', 'seeded by an integration test',
        ${SECRET_EMAIL}, 'active', 'public'
      )
      RETURNING id
    `);
    const seededId = listingRows[0]?.id;
    if (!seededId) throw new Error("failed to seed listings row for PLA-1000 grant tests");
    listingId = seededId;
  });

  afterAll(async () => {
    if (listingId) {
      await dbAdmin.execute(sql`DELETE FROM public.listings WHERE id = ${listingId}`);
    }
    if (ownerId) {
      await dbAdmin.execute(sql`DELETE FROM public.global_accounts WHERE id = ${ownerId}`);
      await dbAdmin.execute(sql`DELETE FROM auth.users WHERE id = ${ownerId}`);
    }
  });

  it("lets anon read public listing columns", async () => {
    const rows = await asRole("anon", `SELECT id, title, status, scope FROM public.listings WHERE id = '${listingId}'`);

    expect(rows.length, "anon must be able to browse public listings").toBe(1);
    expect(rows[0]?.title).toBe("PLA-1000 Test Ride");
  });

  it("hides reply_email from anon", async () => {
    const message = await expectDenied("anon", `SELECT reply_email FROM public.listings WHERE id = '${listingId}'`);

    expect(message, `expected a column-privilege denial, got: ${message}`).toMatch(/permission denied/i);
  });

  it("hides reply_email from authenticated too", async () => {
    const message = await expectDenied(
      "authenticated",
      `SELECT reply_email FROM public.listings WHERE id = '${listingId}'`,
    );

    expect(message).toMatch(/permission denied/i);
  });

  it("still exposes reply_email to the privileged role", async () => {
    const rows = await dbAdmin.execute(sql`SELECT reply_email FROM public.listings WHERE id = ${listingId}`);

    expect(rows[0]?.reply_email).toBe(SECRET_EMAIL);
  });

  it("refuses anon INSERT at the grant layer", async () => {
    const message = await expectDenied(
      "anon",
      `INSERT INTO public.listings (user_id, category, title, body, reply_email) VALUES ('${ownerId}', 'rides', 'nope', 'nope', 'x@y.z')`,
    );
    expect(message, `expected a privilege denial, got: ${message}`).toMatch(/permission denied/i);
  });

  it("refuses anon UPDATE at the grant layer", async () => {
    const message = await expectDenied(
      "anon",
      `UPDATE public.listings SET title = 'defaced' WHERE id = '${listingId}'`,
    );
    expect(message, `expected a privilege denial, got: ${message}`).toMatch(/permission denied/i);
  });

  it("refuses anon DELETE at the grant layer", async () => {
    const message = await expectDenied("anon", `DELETE FROM public.listings WHERE id = '${listingId}'`);
    expect(message, `expected a privilege denial, got: ${message}`).toMatch(/permission denied/i);
  });

  it("refuses anon writes on listing_images at the grant layer", async () => {
    const message = await expectDenied(
      "anon",
      `INSERT INTO public.listing_images (listing_id, storage_path, position) VALUES ('${listingId}', 'x', 1)`,
    );

    expect(message).toMatch(/permission denied/i);
  });

  it("refuses anon writes on listing_flags at the grant layer", async () => {
    const message = await expectDenied(
      "anon",
      `INSERT INTO public.listing_flags (listing_id, user_id, reason) VALUES ('${listingId}', '${ownerId}', 'spam')`,
    );

    expect(message).toMatch(/permission denied/i);
  });

  it("refuses anon writes on listing_replies at the grant layer", async () => {
    const message = await expectDenied(
      "anon",
      `INSERT INTO public.listing_replies (listing_id, from_user_id) VALUES ('${listingId}', '${ownerId}')`,
    );

    expect(message).toMatch(/permission denied/i);
  });
});
