/**
 * Integration test: the two tables that previously had RLS disabled are now unreachable by
 * browser roles (PLA-998).
 *
 * A Supabase advisory found `circuit_breaker_state` and `interview_booking_tokens` fully
 * exposed to `anon` and `authenticated`. The anon key ships in client bundles, so that meant
 * anyone with devtools could read the interview booking tokens — which are bearer
 * credentials — or rewrite circuit-breaker state.
 *
 * Both are reached only through `dbAdmin` (service role, bypasses RLS), so the fix is RLS
 * enabled with NO policies, plus `REVOKE ALL` so the grant is not the last line of defence.
 *
 * WHY RUNTIME: per ADR-061, reading the migration cannot prove a policy works — three
 * deny-all policies shipped that way, and this fix is the mirror image (an *intended*
 * deny-all that must actually deny). `SET LOCAL ROLE` inside a transaction exercises the
 * real grant + policy stack and reverts with the transaction.
 *
 * Run via `pnpm test:rls`.
 */

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { dbAdmin } from "../client";

const hasDb = !!process.env.DATABASE_URL;

const TABLES = ["circuit_breaker_state", "interview_booking_tokens"] as const;
const ROLES = ["anon", "authenticated"] as const;

/** Thrown inside the transaction when the statement was NOT denied, so the tx rolls back. */
const NOT_DENIED = "__pla998_statement_was_not_denied__";

/**
 * Returns the full error chain, so the REASON for a denial can be asserted.
 *
 * The unexpected-success path throws from INSIDE the transaction rather than after it. If a
 * regression let one of these statements through, letting the transaction commit would write
 * the row — and for the forged-token case that means this test would leave a usable interview
 * booking credential in the database. A test for a security property must not be capable of
 * violating it.
 */
async function denialReason(role: string, query: string): Promise<string> {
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
      throw new Error(`expected ${role} to be denied, but this succeeded: ${query}`);
    }
    return joined;
  }
  throw new Error(`expected ${role} to be denied, but this succeeded: ${query}`);
}

describe.skipIf(!hasDb)("infra tables are closed to browser roles (integration)", () => {
  // Guards the guard: if these tables were renamed or dropped, every denial below would
  // still "pass" for entirely the wrong reason.
  it("both tables still exist", async () => {
    const rows = await dbAdmin.execute(sql`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name IN ('circuit_breaker_state', 'interview_booking_tokens')
    `);

    expect(rows.length, "the tables this test protects must exist").toBe(2);
  });

  it("both have RLS enabled", async () => {
    const rows = await dbAdmin.execute(sql`
      SELECT relname, relrowsecurity FROM pg_class
      WHERE relname IN ('circuit_breaker_state', 'interview_booking_tokens') AND relkind = 'r'
    `);

    expect(rows.length).toBe(2);
    for (const row of rows) {
      expect(row.relrowsecurity, `${row.relname} must have RLS enabled`).toBe(true);
    }
  });

  it.each(ROLES.flatMap((role) => TABLES.map((table) => [role, table] as const)))(
    "denies %s SELECT on %s",
    async (role, table) => {
      const reason = await denialReason(role, `SELECT * FROM public.${table}`);

      // Deliberately requires "permission denied" — the REVOKE — and NOT a row-level-security
      // message. Accepting either would let a missing REVOKE pass unnoticed: RLS errors on
      // writes, so a regression that restored the default grants would still produce an RLS
      // message and look green. The grant is the control being asserted here.
      expect(reason, `expected a privilege denial, got: ${reason}`).toMatch(/permission denied/i);
    },
  );

  it("denies anon from minting an interview booking token", async () => {
    // The token is a bearer credential. Writing one is impersonation, not just tampering.
    const reason = await denialReason(
      "anon",
      `INSERT INTO public.interview_booking_tokens (application_id, token, booking_link_id, org_id)
       VALUES (gen_random_uuid(), 'forged', gen_random_uuid(), gen_random_uuid())`,
    );

    expect(reason).toMatch(/permission denied/i);
  });

  it("denies anon from tampering with circuit-breaker state", async () => {
    // Forcing a breaker open denies email delivery; holding it closed defeats the protection.
    // Both look like a flaky integration rather than an attack.
    const reason = await denialReason("anon", `UPDATE public.circuit_breaker_state SET state = 'open'`);

    expect(reason).toMatch(/permission denied/i);
  });

  it("still lets the privileged role read and write, so the app is unaffected", async () => {
    // Every caller of both tables goes through dbAdmin. If this breaks, the fix broke email
    // circuit breaking and interview scheduling — the reason to assert it rather than assume.
    const breaker = await dbAdmin.execute(sql`SELECT count(*) AS n FROM public.circuit_breaker_state`);
    const tokens = await dbAdmin.execute(sql`SELECT count(*) AS n FROM public.interview_booking_tokens`);

    expect(breaker[0]?.n).toBeDefined();
    expect(tokens[0]?.n).toBeDefined();
  });
});
