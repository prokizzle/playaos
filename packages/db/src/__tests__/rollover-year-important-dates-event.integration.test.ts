/**
 * playa-0i3qp.11.19 — rollover_year attaches cloned important dates to the target year's event.
 *
 * Before 20261110221000 every clone was `event_id IS NULL`, a legacy year-keyed row that an event
 * view finds only through legacy_camp_year_details. The clone now takes the single writable event
 * a year-only request for the target year resolves to, and stays annual otherwise. Only evaluating
 * the function proves which event the insert picked, so this seeds one camp per case.
 *
 * Everything runs in one transaction that is always rolled back. Runs only under `pnpm test:rls`
 * (REQUIRE_RLS_TESTS plus a local DATABASE_URL).
 */

import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { withLegacyAnnualSeed } from "../testing/legacy-annual-seed";

const databaseUrl = process.env.DATABASE_URL;
const hasDb = !!databaseUrl;
const requireRlsTests = !!process.env.REQUIRE_RLS_TESTS;

if (requireRlsTests && !hasDb) {
  throw new Error(
    "REQUIRE_RLS_TESTS is set but DATABASE_URL is not. scripts/test-rls.sh must provision a database " +
      "before running this suite — a silent skip would report success having verified nothing.",
  );
}

const ROLLBACK = "__rollover_event_rollback__";
const FROM_YEAR = 2046;
const TO_YEAR = 2047;
const org = (n: number) => `11191119-0000-4000-8000-00000000000${n}`;
const event = (n: number) => `11191119-0001-4000-8000-00000000000${n}`;

/** One camp per case: what the target year looks like when the camp rolls over into it. */
const CASES = {
  startDate: 1, // one published event starting in the target year
  provenance: 2, // one event mapped to the target year only by legacy camp-year provenance
  none: 3, // no event yet: the year stays annual
  ambiguous: 4, // two events: never pick one
  archived: 5, // the only event is archived (ADR-132 read-only)
} as const;

// Seeds in a flagged savepoint, so the rollover_year calls under test stay unflagged.
const seed = (tx: postgres.TransactionSql) =>
  withLegacyAnnualSeed(tx, (s) =>
    s.unsafe(`
  INSERT INTO public.organizations (id, name, slug) VALUES
    ${Object.values(CASES)
      .map((n) => `('${org(n)}', 'Rollover event ${n}', 'rollover-event-it-${n}')`)
      .join(",\n    ")};

  INSERT INTO public.camp_years (year, org_id, status) VALUES
    ${Object.values(CASES)
      .map((n) => `(${FROM_YEAR}, '${org(n)}', 'finalized')`)
      .join(",\n    ")};

  INSERT INTO public.important_dates (org_id, title, date, year, category, slug, is_system) VALUES
    ${Object.values(CASES)
      .map((n) => `('${org(n)}', 'Build week', '${FROM_YEAR}-08-20', ${FROM_YEAR}, 'event', 'build-week', true)`)
      .join(",\n    ")};

  INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone, published_at, archived_at) VALUES
    ('${event(1)}', '${org(CASES.startDate)}', 'burn', 'Burn', 'published', '${TO_YEAR}-08-25', '${TO_YEAR}-09-02', 'UTC', now(), NULL),
    ('${event(2)}', '${org(CASES.provenance)}', 'burn', 'Burn', 'draft', NULL, NULL, NULL, NULL, NULL),
    ('${event(4)}', '${org(CASES.ambiguous)}', 'burn', 'Burn', 'published', '${TO_YEAR}-08-25', '${TO_YEAR}-09-02', 'UTC', now(), NULL),
    ('${event(6)}', '${org(CASES.ambiguous)}', 'decom', 'Decom', 'published', '${TO_YEAR}-10-01', '${TO_YEAR}-10-02', 'UTC', now(), NULL),
    ('${event(5)}', '${org(CASES.archived)}', 'burn', 'Burn', 'archived', '${TO_YEAR}-08-25', '${TO_YEAR}-09-02', 'UTC', now(), now());

  INSERT INTO public.legacy_camp_year_details (org_id, event_id, source_year, source_status)
  VALUES ('${org(CASES.provenance)}', '${event(2)}', ${TO_YEAR}, 'planning');
`),
  );

describe.skipIf(!hasDb || !requireRlsTests)(
  "rollover_year links cloned dates to the target event (integration)",
  () => {
    const client = postgres(databaseUrl ?? "", { max: 1 });
    const cloned = new Map<number, { eventId: string | null; slug: string | null; isSystem: boolean | null }[]>();

    beforeAll(async () => {
      try {
        await client.begin(async (tx) => {
          await seed(tx);
          for (const n of Object.values(CASES)) {
            await tx`SELECT public.rollover_year(${org(n)}::uuid, ${FROM_YEAR}, ${TO_YEAR})`;
            const rows = await tx<{ event_id: string | null; slug: string | null; is_system: boolean | null }[]>`
            SELECT event_id, slug, is_system FROM public.important_dates
             WHERE org_id = ${org(n)} AND year = ${TO_YEAR}`;
            cloned.set(
              n,
              rows.map((row) => ({ eventId: row.event_id, slug: row.slug, isSystem: row.is_system })),
            );
          }
          throw new Error(ROLLBACK);
        });
      } catch (err) {
        if (!(err instanceof Error && err.message === ROLLBACK)) throw err;
      }
    });

    afterAll(async () => {
      await client.end();
    });

    it("attaches the clone to the one event starting in the target year", () => {
      expect(cloned.get(CASES.startDate)).toEqual([{ eventId: event(1), slug: "build-week", isSystem: true }]);
    });

    it("attaches the clone to the event mapped to the target year by provenance", () => {
      expect(cloned.get(CASES.provenance)).toEqual([{ eventId: event(2), slug: "build-week", isSystem: true }]);
    });

    it.each([
      ["no event", CASES.none],
      ["several events", CASES.ambiguous],
      ["only an archived event", CASES.archived],
    ])("keeps the clone annual when the target year has %s", (_name, n) => {
      expect(cloned.get(n)).toEqual([{ eventId: null, slug: "build-week", isSystem: true }]);
    });
  },
);
