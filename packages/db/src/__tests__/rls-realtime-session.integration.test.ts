/**
 * Runtime RLS for browser sessions, over every realtime-published table (PLA-982, ADR-061).
 *
 * Why this exists, given a static audit and an integration test already do:
 *
 *   - `rls-policy-audit.test.ts` reads SQL. It can verify a policy *mentions* an org or user
 *     guard; it cannot evaluate one. A policy keyed on a claim nobody sends looks identical to
 *     a working policy.
 *   - `rls.integration.test.ts` evaluates policies for real, but authenticates via
 *     `buildRlsToken`, which always sets `org_id`. It only ever exercises the token shape that
 *     works, and would have passed against all three deny-all bugs below.
 *
 * Three shipped and survived review in one day: `notification_log_select_org` was deny-all for
 * months; the six other realtime tables were deny-all for the same reason; and the first fix
 * reintroduced it by using a plain `EXISTS (SELECT 1 FROM profiles …)` subquery, which RLS
 * filtered through the org-claim-keyed `profiles_select` and so returned nothing.
 *
 * So the assertions here use {@link buildSessionRlsToken} — `sub` only, no `org_id` — and check
 * BOTH directions. The positive assertion is the one that catches deny-all; a suite that only
 * proves "cross-tenant is blocked" passes trivially when everything is blocked.
 *
 * Realtime is the only path where a browser's own token reaches RLS, which is why coverage is
 * pinned to the `supabase_realtime` publication rather than a hand-kept list.
 *
 * Requires a database with migrations applied:
 *   DATABASE_URL      → privileged role (seed + teardown)
 *   DATABASE_URL_RLS  → restricted `rls_client` role (the subject under test)
 *
 * Locally: `supabase start && supabase db reset --local`, then
 *   pnpm --filter @playa-os/db exec vitest run src/__tests__/rls-realtime-session.integration.test.ts
 * Easiest path is `pnpm test:rls`, which starts the stack, applies migrations, runs both suites,
 * and stops the stack. The .husky/pre-push hook runs it automatically when a push touches
 * supabase/migrations/ or packages/db/. These do NOT run in CI — see scripts/test-rls.sh.
 */

import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { dbAdmin } from "../client";
import { buildRlsToken, buildSessionRlsToken, createRlsClient } from "../rls";
import { randomUUID } from "node:crypto";

const rlsUrl = process.env.DATABASE_URL_RLS;

/**
 * A silent skip is what let the predecessor of this file never run at all, so where these tests
 * are *supposed* to run, a missing URL is a hard error rather than a green skip.
 *
 * Gated on an explicit opt-in rather than `CI`: the ordinary unit-test job also runs with
 * `CI=true` and legitimately has no database, so keying on `CI` would break it.
 * `scripts/test-rls.sh` sets both variables; if its Supabase stack fails to come up, this throws
 * instead of quietly reporting success.
 */
if (process.env.REQUIRE_RLS_TESTS && !rlsUrl) {
  throw new Error(
    "REQUIRE_RLS_TESTS is set but DATABASE_URL_RLS is not. scripts/test-rls.sh must provision a " +
      "local Supabase stack; skipping these tests would hide deny-all RLS policies (PLA-982). " +
      "Run `pnpm test:rls`.",
  );
}

const SUFFIX = "pla982";

/** Tables the `supabase_realtime` publication carries, and how each is expected to behave. */
type Visibility = "admin-only" | "admin-or-owner" | "recipient";

interface RealtimeTable {
  table: string;
  visibility: Visibility;
  /** Seeds one row for the given org owned by the given profile; returns its id. */
  seed: (orgId: string, ownerProfileId: string, ctx: SeedContext) => Promise<string>;
}

interface SeedContext {
  applicationId: string;
  paymentId: string;
  shiftId: string;
  bookingLinkId: string;
  interviewerId: string;
}

async function one(query: ReturnType<typeof sql>): Promise<string> {
  const rows = await dbAdmin.execute<{ id: string }>(query);
  return rows[0].id;
}

const REALTIME_TABLES: RealtimeTable[] = [
  {
    table: "notification_log",
    visibility: "recipient",
    seed: (orgId, owner) =>
      one(sql`
        INSERT INTO notification_log (org_id, user_ids, category, title, body)
        VALUES (${orgId}, ARRAY[${owner}]::uuid[], 'general', 'RLS probe', 'body')
        RETURNING id
      `),
  },
  {
    table: "checkin_log",
    visibility: "admin-only",
    seed: (orgId, owner) =>
      one(sql`
        INSERT INTO checkin_log (org_id, user_id) VALUES (${orgId}, ${owner}) RETURNING id
      `),
  },
  {
    table: "application_audit_logs",
    visibility: "admin-only",
    seed: (orgId, _owner, ctx) =>
      one(sql`
        INSERT INTO application_audit_logs (org_id, application_id, action)
        VALUES (${orgId}, ${ctx.applicationId}, 'approved')
        RETURNING id
      `),
  },
  {
    table: "applications",
    // Admin-only DESPITE carrying user_id: the row holds interviewer_notes and
    // rejection_reason, and RLS is row-level — granting an applicant their own row would
    // hand them the interviewers' private notes about them.
    visibility: "admin-only",
    seed: (_orgId, _owner, ctx) => Promise.resolve(ctx.applicationId),
  },
  {
    table: "interview_bookings",
    visibility: "admin-only",
    seed: (orgId, _owner, ctx) =>
      one(sql`
        INSERT INTO interview_bookings (
          org_id, booking_link_id, application_id, interviewer_id,
          candidate_name, candidate_email, starts_at, ends_at, candidate_timezone
        )
        VALUES (
          ${orgId}, ${ctx.bookingLinkId}, ${ctx.applicationId}, ${ctx.interviewerId},
          'Candidate', 'candidate@example.com', now(), now() + interval '30 min', 'UTC'
        )
        RETURNING id
      `),
  },
  {
    table: "dues_payments",
    visibility: "admin-or-owner",
    seed: (orgId, owner, ctx) =>
      one(sql`
        INSERT INTO dues_payments (org_id, payment_id, user_id, year, description, price, total)
        VALUES (${orgId}, ${ctx.paymentId}, ${owner}, 2026, 'Camp dues', 100, 100)
        RETURNING id
      `),
  },
  {
    table: "shift_signups",
    visibility: "admin-or-owner",
    seed: (orgId, owner, ctx) =>
      one(sql`
        INSERT INTO shift_signups (org_id, shift_id, user_id)
        VALUES (${orgId}, ${ctx.shiftId}, ${owner})
        RETURNING id
      `),
  },
];

/**
 * Child tables to clear for a given org, in FK order.
 *
 * These org_id FKs are NOT ON DELETE CASCADE, so deleting an org first raises 23503.
 * Used by BOTH the seed and the teardown: a run that dies before teardown leaves its orgs behind
 * (they are recovered by stable slug on the next run), and without a purge on the way in, their
 * child rows would accumulate indefinitely across failed runs.
 */
const ORG_CHILD_TABLES = [
  "application_audit_logs",
  "interview_bookings",
  "notification_log",
  "checkin_log",
  "dues_payments",
  "shift_signups",
  "interviewers",
  "booking_links",
  "applications",
  "payments",
  "shifts",
  "shift_types",
  "profiles",
] as const;

async function purgeOrgData(orgIds: string[]): Promise<void> {
  if (orgIds.length === 0) return;
  for (const table of ORG_CHILD_TABLES) {
    // `IN ${orgIds}` is correct: drizzle expands an interpolated array into a parenthesized
    // parameter list, NOT a single array bind. Rendered via PgDialect it is
    //   DELETE FROM "profiles" WHERE org_id IN ($1, $2)
    // and it executes for a single-element array too. Two review bots have read this as invalid
    // SQL, so the note stays. `inArray()` would be the idiomatic alternative but needs a column
    // object, and the table here is dynamic (sql.identifier), so there is none to pass.
    await dbAdmin.execute(sql`DELETE FROM ${sql.identifier(table)} WHERE org_id IN ${orgIds}`);
  }
}

describe.skipIf(!rlsUrl)("RLS — realtime tables under a bare browser session (integration)", () => {
  const rlsClient = createRlsClient(rlsUrl ?? "");

  // Org A holds an admin and a plain member. Org B exists only to prove cross-tenant denial.
  const adminUser = randomUUID();
  const memberUser = randomUUID();
  const otherOrgUser = randomUUID();

  let orgAId: string;
  let orgBId: string;
  // No adminProfileId: the admin is identified to RLS by its `sub` (adminUser), and
  // current_is_org_admin resolves the profile itself. Nothing here needs the row id.
  let memberProfileId: string;
  let otherProfileId: string;

  /** table → row id, per org. */
  const rowsA = new Map<string, string>();
  const rowsB = new Map<string, string>();

  /** ON CONFLICT recovers a row left behind by a failed teardown rather than duplicating it. */
  function seedOrg(slug: string, name: string): Promise<string> {
    return one(sql`
      INSERT INTO organizations (name, slug) VALUES (${name}, ${slug})
      ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
      RETURNING id
    `);
  }

  /**
   * `profiles.supabase_user_id` is FK-constrained to `auth.users.id`, so the auth row has to
   * exist before the profile. Only `id` is required; everything else on auth.users is
   * nullable or defaulted.
   */
  function seedAuthUser(supabaseUserId: string): Promise<unknown> {
    return dbAdmin.execute(sql`
      INSERT INTO auth.users (id, email)
      VALUES (${supabaseUserId}, ${`${supabaseUserId.slice(0, 8)}@example.com`})
      ON CONFLICT (id) DO NOTHING
    `);
  }

  /** profiles.id has no default, so it must be supplied. */
  async function seedProfile(opts: { orgId: string; supabaseUserId: string; role: string }): Promise<string> {
    const id = randomUUID();
    await dbAdmin.execute(sql`
      INSERT INTO profiles (id, org_id, referral_code, supabase_user_id, role, status, email)
      VALUES (
        ${id}, ${opts.orgId}, ${`ref-${id.slice(0, 8)}`}, ${opts.supabaseUserId},
        ${opts.role}, 'active', ${`${opts.role}-${id.slice(0, 8)}@example.com`}
      )
    `);
    return id;
  }

  async function seedSupport(orgId: string, ownerProfileId: string): Promise<SeedContext> {
    const applicationId = await one(sql`
      INSERT INTO applications (org_id, user_id, year) VALUES (${orgId}, ${ownerProfileId}, 2026)
      RETURNING id
    `);
    const paymentId = await one(sql`
      INSERT INTO payments (org_id, user_id, amount) VALUES (${orgId}, ${ownerProfileId}, 100)
      RETURNING id
    `);
    const shiftTypeId = await one(sql`
      INSERT INTO shift_types (org_id, name) VALUES (${orgId}, 'RLS probe shift') RETURNING id
    `);
    const shiftId = await one(sql`
      INSERT INTO shifts (org_id, shift_type_id, shift_date, year)
      VALUES (${orgId}, ${shiftTypeId}, '2026-08-25', 2026)
      RETURNING id
    `);
    const bookingLinkId = await one(sql`
      INSERT INTO booking_links (org_id, slug) VALUES (${orgId}, ${`rls-${randomUUID().slice(0, 8)}`})
      RETURNING id
    `);
    const interviewerId = await one(sql`
      INSERT INTO interviewers (org_id, user_id) VALUES (${orgId}, ${ownerProfileId}) RETURNING id
    `);
    return { applicationId, paymentId, shiftId, bookingLinkId, interviewerId };
  }

  beforeAll(async () => {
    orgAId = await seedOrg(`rls-realtime-a-${SUFFIX}`, "RLS Realtime — Org A (PLA-982)");
    orgBId = await seedOrg(`rls-realtime-b-${SUFFIX}`, "RLS Realtime — Org B (PLA-982)");

    // Clear anything a previous run left behind before seeding. The org slugs are stable, so a
    // run that died before teardown hands its orgs to this one; its child rows would otherwise
    // pile up run after run. Note the seed does NOT collide — every profile and supabase user id
    // is a fresh randomUUID, verified by running twice with teardown disabled (33/33 both times).
    // This is about hygiene, not about avoiding a constraint violation.
    await purgeOrgData([orgAId, orgBId]);

    for (const u of [adminUser, memberUser, otherOrgUser]) await seedAuthUser(u);

    await seedProfile({ orgId: orgAId, supabaseUserId: adminUser, role: "admin" });
    memberProfileId = await seedProfile({ orgId: orgAId, supabaseUserId: memberUser, role: "member" });
    otherProfileId = await seedProfile({ orgId: orgBId, supabaseUserId: otherOrgUser, role: "admin" });

    // Org A rows are owned by the plain member, so "owner" and "admin" are distinguishable.
    const ctxA = await seedSupport(orgAId, memberProfileId);
    const ctxB = await seedSupport(orgBId, otherProfileId);

    for (const t of REALTIME_TABLES) {
      rowsA.set(t.table, await t.seed(orgAId, memberProfileId, ctxA));
      rowsB.set(t.table, await t.seed(orgBId, otherProfileId, ctxB));
    }
  }, 60_000);

  afterAll(async () => {
    await purgeOrgData([orgAId, orgBId]);
    await dbAdmin.execute(sql`DELETE FROM organizations WHERE id IN (${orgAId}, ${orgBId})`);
    await dbAdmin.execute(sql`DELETE FROM auth.users WHERE id IN (${adminUser}, ${memberUser}, ${otherOrgUser})`);
  }, 60_000);

  /** Read one row by id as the given Supabase user, using a bare session token. */
  async function readAs(supabaseUserId: string, table: string, rowId: string): Promise<boolean> {
    const rows = await rlsClient.rls(buildSessionRlsToken({ supabaseUserId }), async (tx) =>
      tx.execute<{ id: string }>(sql`SELECT id FROM ${sql.identifier(table)} WHERE id = ${rowId}`),
    );
    return rows.length > 0;
  }

  it("the publication is non-empty and every published table is covered here", async () => {
    const published = await dbAdmin.execute<{ tablename: string }>(sql`
      SELECT tablename FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public'
      ORDER BY tablename
    `);
    const names = published.map((r) => r.tablename);

    // An empty publication is the PLA-977 bug: every subscription silently receives nothing.
    expect(names.length, "supabase_realtime carries no tables — realtime is dead").toBeGreaterThan(0);

    const covered = new Set(REALTIME_TABLES.map((t) => t.table));
    const uncovered = names.filter((n) => !covered.has(n));
    expect(
      uncovered,
      "published tables with no runtime RLS test — a browser session's token reaches RLS here, " +
        "so an untested policy can be deny-all (or over-broad) without anything failing",
    ).toEqual([]);
  });

  describe.each(REALTIME_TABLES)("$table ($visibility)", ({ table, visibility }) => {
    // The positive case. This is the assertion that catches deny-all; without it the suite
    // below passes trivially when a policy grants nothing at all.
    it("an authorized bare session CAN read the row", async () => {
      const rowId = rowsA.get(table);
      expect(rowId, "seed did not produce a row").toBeTruthy();

      const authorized = visibility === "recipient" ? memberUser : adminUser;
      expect(
        await readAs(authorized, table, rowId as string),
        `${table} returned nothing to an authorized browser session — the policy is deny-all ` +
          "for session-mode logins (the PLA-977/978 failure). Check it keys on `sub`, not " +
          "`current_org_id()`, and that any subquery against another RLS-protected table goes " +
          "through a SECURITY DEFINER resolver.",
      ).toBe(true);
    });

    it("a bare session from another org CANNOT read the row", async () => {
      const rowId = rowsA.get(table);
      expect(await readAs(otherOrgUser, table, rowId as string)).toBe(false);
    });

    it("this org's admin cannot read the other org's row", async () => {
      const rowId = rowsB.get(table);
      expect(await readAs(adminUser, table, rowId as string)).toBe(false);
    });

    if (visibility === "admin-only") {
      it("a non-admin member of the same org CANNOT read the row", async () => {
        const rowId = rowsA.get(table);
        expect(
          await readAs(memberUser, table, rowId as string),
          `${table} is admin-only; a plain member must not see it`,
        ).toBe(false);
      });
    }

    if (visibility === "admin-or-owner") {
      it("the owning member CAN read their own row", async () => {
        const rowId = rowsA.get(table);
        expect(await readAs(memberUser, table, rowId as string)).toBe(true);
      });
    }

    if (visibility === "recipient") {
      it("a non-recipient in the same org CANNOT read the row", async () => {
        const rowId = rowsA.get(table);
        expect(
          await readAs(adminUser, table, rowId as string),
          `${table} is recipient-scoped; being an org admin must not grant it`,
        ).toBe(false);
      });
    }
  });

  /**
   * Pins the SECURITY DEFINER requirement directly (ADR-061). Both resolvers read `profiles`,
   * which is itself RLS-protected by the org-claim-keyed `profiles_select`. Drop SECURITY
   * DEFINER from either and it returns empty for exactly the bare sessions it must serve —
   * which is the bug the first PLA-978 fix shipped.
   */
  describe("policy predicates that read another RLS-protected table", () => {
    it("current_profile_ids_in_org resolves the caller's profile under a bare session", async () => {
      const rows = await rlsClient.rls(buildSessionRlsToken({ supabaseUserId: memberUser }), (tx) =>
        tx.execute<{ ids: string[] }>(sql`SELECT public.current_profile_ids_in_org(${orgAId}::uuid) AS ids`),
      );
      expect(
        rows[0]?.ids ?? [],
        "resolver returned no profile ids — RLS on `profiles` is filtering it, so it is not " +
          "SECURITY DEFINER (ADR-061)",
      ).toContain(memberProfileId);
    });

    it("current_is_org_admin is true for an admin and false for a member, under a bare session", async () => {
      const check = (user: string) =>
        rlsClient.rls(buildSessionRlsToken({ supabaseUserId: user }), (tx) =>
          tx.execute<{ ok: boolean }>(sql`SELECT public.current_is_org_admin(${orgAId}::uuid) AS ok`),
        );

      const asAdmin = await check(adminUser);
      expect(asAdmin[0]?.ok, "admin not recognised — resolver is being filtered by RLS").toBe(true);

      const asMember = await check(memberUser);
      expect(asMember[0]?.ok, "plain member must not be treated as an org admin").toBe(false);
    });

    it("current_org_id is NULL for a bare session, so org-claim-keyed policies fail closed", async () => {
      const rows = await rlsClient.rls(buildSessionRlsToken({ supabaseUserId: adminUser }), (tx) =>
        tx.execute<{ org: string | null }>(sql`SELECT public.current_org_id() AS org`),
      );
      // This is the root cause of every deny-all above, asserted directly: a browser session
      // carries no org_id, so any policy depending on this claim matches nothing.
      expect(rows[0]?.org ?? null).toBeNull();
    });

    it("buildRlsToken DOES carry org_id — the shape that masked the bugs", async () => {
      const rows = await rlsClient.rls(buildRlsToken({ supabaseUserId: adminUser, orgId: orgAId }), (tx) =>
        tx.execute<{ org: string | null }>(sql`SELECT public.current_org_id() AS org`),
      );
      // Contrast with the assertion above: tested only this way, an org-claim-keyed policy
      // looks healthy. That is why the suite uses buildSessionRlsToken throughout.
      expect(rows[0]?.org).toBe(orgAId);
    });
  });
});
