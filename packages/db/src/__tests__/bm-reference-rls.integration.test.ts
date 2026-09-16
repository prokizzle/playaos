/**
 * Integration test: the Burning Man reference tables are publicly readable but not
 * publicly writable, and contact PII is not exposed to the anon key (PLA-989).
 *
 * WHY THIS IS NOT A STATIC AUDIT: per ADR-061, reading policy SQL cannot distinguish a
 * working policy from one that denies everything (or permits everything) at runtime. Three
 * deny-all policies shipped that way. These tables are the inverse risk — they are meant to
 * be world-readable, so the failure mode is accidental *write* access and accidental PII
 * exposure, neither of which is visible by reading the migration.
 *
 * The subject here is the **anon role**, not `rls_client`. These tables are served through
 * `dbAdmin` (like `listings` / `listPublicCamps`), which bypasses RLS entirely, so RLS and
 * column grants exist to protect direct access with the publishable key — a browser, a
 * curious user, or a future portal query. That is the thing worth testing.
 *
 * Anon read is deliberate, not an oversight left over from the pre-ADR-062 world. The hosted
 * MCP app now requires a free account, but ADR-062 keeps the public REST API as the
 * unauthenticated surface for this exact data (`GET /api/public/events`, `/api/public/art`).
 *
 * `SET LOCAL ROLE` inside a transaction exercises the real grant + policy stack as anon
 * would hit it, and reverts automatically. Seeding runs as the privileged role first.
 *
 * Run via `pnpm test:rls` (provisions the stack), or directly with a local stack up:
 *   pnpm --filter @playa-os/db exec vitest run src/__tests__/bm-reference-rls.integration.test.ts
 */

import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { dbAdmin } from "../client";

const hasDb = !!process.env.DATABASE_URL;

const UID = "pla989_test_camp";
const ART_UID = "pla989_test_art";
const EVENT_UID = "pla1183_test_event";
const YEAR = 2001; // outside live BM ingest years; must be >= 2000 for rebuild_bm_occurrences
const SECRET_EMAIL = "leaked-if-you-can-read-this@example.com";

/**
 * Run one statement as `role`.
 *
 * `SET LOCAL` is scoped to the surrounding transaction and reverts when it ends, so the
 * connection never keeps the role — that, not a rollback, is what contains it. The
 * transaction COMMITS on success; nothing leaks because the only statements that reach a
 * commit here are reads. Every write this suite issues is expected to be rejected, which
 * aborts the transaction anyway.
 */
async function asRole(role: "anon" | "authenticated", query: string) {
  return dbAdmin.transaction(async (tx) => {
    await tx.execute(sql.raw(`SET LOCAL ROLE ${role}`));
    return tx.execute(sql.raw(query));
  });
}

/**
 * Asserts the statement is rejected, and returns the full reason so the CAUSE can be
 * checked — "it threw" is not enough when a missing table also throws.
 *
 * Drizzle wraps driver errors, and its own `.message` is only `Failed query: <sql>`; the
 * Postgres text ("permission denied for table …") lives on the wrapped cause. Matching the
 * outer message alone would silently accept any failure at all.
 */
async function expectDenied(role: "anon" | "authenticated", query: string): Promise<string> {
  try {
    await asRole(role, query);
  } catch (err) {
    const chain: string[] = [];
    for (let e: unknown = err; e instanceof Error; e = (e as { cause?: unknown }).cause) {
      chain.push(e.message);
    }
    return chain.join(" | ");
  }
  throw new Error(`expected ${role} to be denied, but the statement succeeded: ${query}`);
}

describe.skipIf(!hasDb)("BM reference tables — public read, no public write (integration)", () => {
  beforeAll(async () => {
    await dbAdmin.execute(sql`
      INSERT INTO public.bm_camps (uid, year, name, description, contact_email, accepting_campers)
      VALUES (${UID}, ${YEAR}, 'PLA-989 Test Camp', 'seeded by an integration test', ${SECRET_EMAIL}, true)
      ON CONFLICT (uid, year) DO UPDATE SET contact_email = EXCLUDED.contact_email
    `);
    await dbAdmin.execute(sql`
      INSERT INTO public.bm_art (uid, year, name, contact_email)
      VALUES (${ART_UID}, ${YEAR}, 'PLA-989 Test Art', ${SECRET_EMAIL})
      ON CONFLICT (uid, year) DO NOTHING
    `);
    await dbAdmin.execute(sql`
      INSERT INTO public.bm_events (uid, year, title, occurrence_set)
      VALUES (
        ${EVENT_UID},
        ${YEAR},
        'PLA-1183 Test Event',
        ${JSON.stringify([{ start_time: "2001-08-25T06:00:00-07:00", end_time: "2001-08-25T07:00:00-07:00" }])}::jsonb
      )
      ON CONFLICT (uid, year) DO NOTHING
    `);
    await dbAdmin.execute(sql`
      INSERT INTO public.bm_occurrences (event_uid, year, start_time, end_time, date)
      VALUES (
        ${EVENT_UID},
        ${YEAR},
        '2001-08-25T13:00:00+00'::timestamptz,
        '2001-08-25T14:00:00+00'::timestamptz,
        '2001-08-25'::date
      )
      ON CONFLICT (event_uid, year, start_time) DO NOTHING
    `);
  });

  afterAll(async () => {
    await dbAdmin.execute(sql`DELETE FROM public.bm_occurrences WHERE year = ${YEAR}`);
    await dbAdmin.execute(sql`DELETE FROM public.bm_events WHERE uid = ${EVENT_UID} AND year = ${YEAR}`);
    await dbAdmin.execute(sql`DELETE FROM public.bm_camps WHERE uid = ${UID} AND year = ${YEAR}`);
    await dbAdmin.execute(sql`DELETE FROM public.bm_art WHERE uid = ${ART_UID} AND year = ${YEAR}`);
  });

  // Positive case FIRST and deliberately: every denial assertion below would also pass
  // against a table that does not exist, or one anon cannot see at all. This is what makes
  // the rest of the suite mean something.
  it("lets anon read public reference rows", async () => {
    const rows = await asRole("anon", `SELECT uid, name, accepting_campers FROM public.bm_camps WHERE year = ${YEAR}`);

    expect(rows.length, "anon must be able to read public BM data").toBe(1);
    expect(rows[0]?.name).toBe("PLA-989 Test Camp");
  });

  it("lets anon read bm_occurrences calendar rows", async () => {
    const rows = await asRole("anon", `SELECT event_uid, year, date FROM public.bm_occurrences WHERE year = ${YEAR}`);

    expect(rows.length, "anon must be able to read bm_occurrences").toBe(1);
    expect(rows[0]?.event_uid).toBe(EVENT_UID);
  });

  it("rebuild_bm_occurrences replaces the year from bm_events.occurrence_set", async () => {
    await dbAdmin.execute(sql`
      UPDATE public.bm_events
      SET occurrence_set = ${JSON.stringify([
        { start_time: "2001-08-25T06:00:00-07:00", end_time: "2001-08-25T07:00:00-07:00" },
        { start_time: "2001-08-25T06:00:00-07:00", end_time: "2001-08-25T08:00:00-07:00" },
        { start_time: "2001-99-99T99:99:00-07:00", end_time: "2001-08-25T09:00:00-07:00" },
        { start_time: "2001-08-26T10:00:00-07:00", end_time: "2001-08-26T11:00:00-07:00" },
      ])}::jsonb
      WHERE uid = ${EVENT_UID} AND year = ${YEAR}
    `);

    const rebuilt = await dbAdmin.execute(sql`SELECT public.rebuild_bm_occurrences(${YEAR}) AS n`);
    expect(Number(rebuilt[0]?.n)).toBe(2);

    const rows = await dbAdmin.execute(
      sql`SELECT event_uid, start_time::text AS start_time, date::text AS date
          FROM public.bm_occurrences
          WHERE year = ${YEAR}
          ORDER BY start_time`,
    );
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.date)).toEqual(["2001-08-25", "2001-08-26"]);
    // Duplicate start_time keeps the later end_time (ORDER BY end_time DESC).
    expect(String(rows[0]?.start_time)).toContain("2001-08-25");
  });

  it("lets anon read the recruiting signal, which is the point of publishing it", async () => {
    const rows = await asRole("anon", `SELECT uid FROM public.bm_camps WHERE year = ${YEAR} AND accepting_campers`);

    expect(rows.length).toBe(1);
  });

  it.each([
    ["bm_camps", "contact_email"],
    ["bm_art", "contact_email"],
    ["bm_events", "contact"],
  ])("hides %s.%s from anon", async (table, column) => {
    const message = await expectDenied("anon", `SELECT ${column} FROM public.${table}`);

    // The reason matters. A missing table or a deny-all policy would also "fail" here, and
    // would mean something entirely different.
    expect(message, `expected a column-privilege denial, got: ${message}`).toMatch(/permission denied/i);
  });

  it("hides contact PII from signed-in users too, not just anon", async () => {
    // Upstream puts these behind an API key; any authenticated visitor holding the
    // publishable key must not be able to bulk-harvest them either.
    const message = await expectDenied("authenticated", `SELECT contact_email FROM public.bm_camps`);

    expect(message).toMatch(/permission denied/i);
  });

  it("still exposes the contact columns to the privileged role that ingests them", async () => {
    // The column grants must not lock out the sync consumer or a future support tool.
    const rows = await dbAdmin.execute(
      sql`SELECT contact_email FROM public.bm_camps WHERE uid = ${UID} AND year = ${YEAR}`,
    );

    expect(rows[0]?.contact_email).toBe(SECRET_EMAIL);
  });

  it.each([
    ["INSERT", `INSERT INTO public.bm_camps (uid, year, name) VALUES ('anon_write', ${YEAR}, 'nope')`],
    ["UPDATE", `UPDATE public.bm_camps SET name = 'defaced' WHERE year = ${YEAR}`],
    ["DELETE", `DELETE FROM public.bm_camps WHERE year = ${YEAR}`],
    [
      "INSERT bm_occurrences",
      `INSERT INTO public.bm_occurrences (event_uid, year, start_time, end_time, date) VALUES ('${EVENT_UID}', ${YEAR}, '2001-08-26T13:00:00+00', '2001-08-26T14:00:00+00', '2001-08-26')`,
    ],
    ["UPDATE bm_occurrences", `UPDATE public.bm_occurrences SET date = '2001-01-01' WHERE year = ${YEAR}`],
    ["DELETE bm_occurrences", `DELETE FROM public.bm_occurrences WHERE year = ${YEAR}`],
  ])("refuses anon %s", async (_verb, query) => {
    const message = await expectDenied("anon", query);

    // Two controls stand here: the grant was revoked (permission denied) AND no write
    // policy exists (row-level security). Either message is a pass; both being absent is not.
    expect(message).toMatch(/permission denied|row-level security/i);
  });

  it("refuses authenticated writes as well", async () => {
    const message = await expectDenied(
      "authenticated",
      `UPDATE public.bm_camps SET name = 'defaced' WHERE year = ${YEAR}`,
    );

    expect(message).toMatch(/permission denied|row-level security/i);
  });

  it("keeps sync history private", async () => {
    // bm_sync_runs records our failure modes and whether the API key is configured at all.
    // It is operational data, not public reference data.
    const message = await expectDenied("anon", `SELECT * FROM public.bm_sync_runs`);

    expect(message).toMatch(/permission denied/i);
  });

  it.each(["bm_embeddings", "bm_embedding_runs"])("keeps %s private", async (table) => {
    const message = await expectDenied("anon", `SELECT * FROM public.${table}`);

    expect(message).toMatch(/permission denied/i);
  });
});
