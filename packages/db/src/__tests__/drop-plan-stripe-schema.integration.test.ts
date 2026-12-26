/**
 * Integration test: the paywall contract migration (20261225190000_drop_plan_stripe_schema.sql,
 * ADR-138) leaves no plan, Stripe or per-org rate limit schema behind, and rewrites the marketing
 * home CTAs.
 *
 * Raw SQL only, so it checks the migration itself, not application code. The page_blocks tests
 * rerun the migration's own UPDATE statement, read from the migration file.
 *
 * Requires REQUIRE_RLS_TESTS and DATABASE_URL pointing at an isolated local Supabase instance
 * (`pnpm test:rls`). Skips cleanly otherwise, so the regular CI unit-test job is unaffected.
 */

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { dbAdmin } from "../client";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const hasDb = !!process.env.DATABASE_URL && !!process.env.REQUIRE_RLS_TESTS;

const DROPPED_COLUMNS: ReadonlyArray<readonly [string, string]> = [
  ["organizations", "plan"],
  ["organizations", "plan_expires_at"],
  ["organizations", "stripe_customer_id"],
  ["organizations", "stripe_subscription_id"],
  ["organizations", "last_stripe_event_at"],
  ["org_configs", "plan_tier"],
];

const MIGRATION_PATH = resolve(__dirname, "../../../../supabase/migrations/20261225190000_drop_plan_stripe_schema.sql");

/** The migration's section-5 UPDATE of the global home page_blocks row, verbatim minus its semicolon. */
function homeCtaUpdate(): string {
  const match = readFileSync(MIGRATION_PATH, "utf8").match(/UPDATE public\.page_blocks[\s\S]*?\n {2}\)(?=;)/);
  if (!match) throw new Error("page_blocks UPDATE not found in the migration");
  return match[0];
}

const ROLLBACK = "rollback";

/** Runs fn in a transaction that is always rolled back. */
async function inRolledBackTx(fn: (tx: Parameters<Parameters<typeof dbAdmin.transaction>[0]>[0]) => Promise<void>) {
  await dbAdmin
    .transaction(async (tx) => {
      await fn(tx);
      throw new Error(ROLLBACK);
    })
    .catch((e: unknown) => {
      if (!(e instanceof Error) || e.message !== ROLLBACK) throw e;
    });
}

interface PgError {
  code?: string;
  constraint_name?: string;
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

describe.skipIf(!hasDb)("drop plan and Stripe schema migration (ADR-138)", () => {
  it.each(DROPPED_COLUMNS)("drops %s.%s", async (table, column) => {
    const rows = await dbAdmin.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = ${table} AND column_name = ${column}`);
    expect(rows[0]?.n).toBe(0);
  });

  it("drops the per-org rate limiter: table, cleanup function and cron job", async () => {
    const rows = await dbAdmin.execute<{ tbl: string | null; fn: string | null; jobs: number }>(sql`
      SELECT
        to_regclass('public.rate_limits')::text AS tbl,
        to_regprocedure('public.cron_rate_limits_cleanup()')::text AS fn,
        (SELECT count(*)::int FROM cron.job WHERE jobname = 'cron-rate-limits-cleanup') AS jobs`);
    expect(rows[0]).toEqual({ tbl: null, fn: null, jobs: 0 });
  });

  it("keeps the per-key rate limiter and its cron job", async () => {
    const rows = await dbAdmin.execute<{ tbl: string | null; jobs: number }>(sql`
      SELECT
        to_regclass('public.api_key_rate_limits')::text AS tbl,
        (SELECT count(*)::int FROM cron.job WHERE jobname = 'cron-api-key-rate-limits-cleanup') AS jobs`);
    expect(rows[0]).toEqual({ tbl: "api_key_rate_limits", jobs: 1 });
  });

  it("rejects webhook_logs rows with provider 'stripe'", async () => {
    // The CHECK fires before the org_id foreign key, so a random org id is enough.
    const insert = dbAdmin.execute(sql`
      INSERT INTO webhook_logs (org_id, provider, event_type, payload)
      VALUES (${randomUUID()}, 'stripe', 'invoice.paid', '{}'::jsonb)`);
    expect(await pgErrorOf(insert)).toMatchObject({ code: "23514", constraint_name: "webhook_logs_provider_check" });
  });

  it("replaces the home page Start Free and See Pricing CTAs", async () => {
    const rows = await dbAdmin.execute<{ blocks: string }>(sql`
      SELECT blocks::text AS blocks FROM page_blocks WHERE org_id IS NULL AND page_id = 'home'`);
    expect(rows).toHaveLength(1);
    const blocks = rows[0]?.blocks ?? "";
    expect(blocks).not.toContain("Start Free");
    expect(blocks).not.toContain("/pricing");
    expect(blocks).toContain("Request your camp's portal");
    expect(blocks).toContain("mailto:hello@playaos.app?subject=Request%20a%20camp%20on%20PlayaOS");
    expect(blocks).toContain('"/features"');
  });

  it("leaves the global pricing page row in place", async () => {
    const rows = await dbAdmin.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM page_blocks WHERE org_id IS NULL AND page_id = 'pricing'`);
    expect(rows[0]?.n).toBe(1);
  });

  it("rewrites nothing when the home page CTA update runs again", async () => {
    await inRolledBackTx(async (tx) => {
      const updated = await tx.execute<{ page_id: string }>(sql.raw(`${homeCtaUpdate()} RETURNING pb.page_id`));
      expect(updated).toHaveLength(0);
    });
  });

  it("rewrites only blocks that still have the old copy, leaving an edited hero alone", async () => {
    await inRolledBackTx(async (tx) => {
      // An admin edited the hero; the bottom CTA still has the old "Start Free" copy.
      await tx.execute(sql`
        UPDATE page_blocks SET blocks = (
          SELECT jsonb_agg(
            CASE
              WHEN b ->> 'id' = 'home-hero-1' THEN jsonb_set(
                jsonb_set(b, '{props,primaryCta}', '{"label": "Join us", "href": "/join"}'::jsonb),
                '{props,secondaryCta}', '{"label": "Read more", "href": "/about"}'::jsonb)
              WHEN b ->> 'id' = 'home-cta-1' THEN jsonb_set(b, '{props,cta}', '{"label": "Start Free", "href": "/login"}'::jsonb)
              ELSE b
            END ORDER BY e.ord)
          FROM jsonb_array_elements(blocks) WITH ORDINALITY AS e(b, ord))
        WHERE org_id IS NULL AND page_id = 'home'`);

      const updated = await tx.execute<{ page_id: string }>(sql.raw(`${homeCtaUpdate()} RETURNING pb.page_id`));
      expect(updated).toHaveLength(1);

      const rows = await tx.execute<{ hero: unknown; cta: unknown }>(sql`
        SELECT
          (SELECT b -> 'props' -> 'primaryCta' FROM jsonb_array_elements(blocks) b WHERE b ->> 'id' = 'home-hero-1') AS hero,
          (SELECT b -> 'props' -> 'cta' -> 'label' FROM jsonb_array_elements(blocks) b WHERE b ->> 'id' = 'home-cta-1') AS cta
        FROM page_blocks WHERE org_id IS NULL AND page_id = 'home'`);
      expect(rows[0]).toEqual({ hero: { label: "Join us", href: "/join" }, cta: "Request your camp's portal" });
    });
  });
});
