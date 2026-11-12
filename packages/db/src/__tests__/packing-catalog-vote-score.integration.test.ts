// @vitest-environment node

/**
 * Integration test: voteOnCatalogItem keeps packing_catalog_items.vote_score equal to the sum of
 * the item's votes (playa-0i3qp.11.116).
 *
 * Since `*_drop_packing_catalog_votes_browser_writes.sql`, voteOnCatalogItem is the only writer of
 * packing_catalog_votes, so the score stays correct only if it does. It runs its own transaction,
 * so the fixtures are committed and removed in afterAll. Run via `pnpm test:rls`.
 */

import { sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { dbAdmin } from "../client";
import { voteOnCatalogItem } from "../queries/packing-catalog";
import { randomUUID } from "node:crypto";

const required = !!process.env.REQUIRE_RLS_TESTS;
if (required && !process.env.DATABASE_URL) throw new Error("Vote-score tests need an isolated DATABASE_URL");

const alice = randomUUID();
const bob = randomUUID();
const itemId = randomUUID();

afterAll(async () => {
  if (!required) return;
  await dbAdmin.execute(sql`DELETE FROM packing_catalog_items WHERE id = ${itemId}`);
  await dbAdmin.execute(sql`DELETE FROM global_accounts WHERE id IN (${alice}, ${bob})`);
  await dbAdmin.execute(sql`DELETE FROM auth.users WHERE id IN (${alice}, ${bob})`);
});

async function scoreAndSum(): Promise<{ score: number; sum: number; votes: number }> {
  const [row] = await dbAdmin.execute<{ score: number; sum: number; votes: number }>(sql`
    SELECT i.vote_score AS score,
      coalesce((SELECT sum(v.value)::int FROM packing_catalog_votes v WHERE v.catalog_item_id = i.id), 0) AS sum,
      (SELECT count(*)::int FROM packing_catalog_votes v WHERE v.catalog_item_id = i.id) AS votes
    FROM packing_catalog_items i WHERE i.id = ${itemId}`);
  if (!row) throw new Error("catalog item fixture missing");
  return row;
}

describe.skipIf(!required)("voteOnCatalogItem keeps vote_score equal to the sum of votes (playa-0i3qp.11.116)", () => {
  it("holds across a first vote, a repeat and a flip for two voters", async () => {
    // sync_global_account_from_auth_user provisions the matching global_accounts rows.
    await dbAdmin.execute(sql`INSERT INTO auth.users (id, email) VALUES
      (${alice}, ${`vote-score-a-${alice}@grants.invalid`}), (${bob}, ${`vote-score-b-${bob}@grants.invalid`})`);
    await dbAdmin.execute(sql`INSERT INTO packing_catalog_items (id, submitter_id, name, category)
      VALUES (${itemId}, ${alice}, '11.116 vote score', 'gear')`);

    const steps: Array<[string, string, 1 | -1, { score: number; votes: number }]> = [
      ["alice first vote", alice, 1, { score: 1, votes: 1 }],
      ["alice repeat", alice, 1, { score: 1, votes: 1 }],
      ["bob first vote", bob, -1, { score: 0, votes: 2 }],
      ["alice flip", alice, -1, { score: -2, votes: 2 }],
      ["bob repeat", bob, -1, { score: -2, votes: 2 }],
      ["bob flip", bob, 1, { score: 0, votes: 2 }],
    ];
    for (const [label, voter, value, expected] of steps) {
      await voteOnCatalogItem(voter, itemId, value);
      const { score, sum, votes } = await scoreAndSum();
      expect({ label, score, votes }).toEqual({ label, ...expected });
      expect({ label, score }).toEqual({ label, score: sum });
    }
  });
});
