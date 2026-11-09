// @vitest-environment node

/**
 * playa-0i3qp.11.2.25 (#2339 review): an admin `assign_fee` racing the delete of the acting admin.
 *
 * The fee row references the admin (`assigned_by`) as well as the member (`user_id`). Deleting the
 * admin locks the admin FOR UPDATE and every profile it referred FOR NO KEY UPDATE, in id order
 * (`lockProfilesForDelete`). An `assign_fee` that locked only the member, and reached the admin late
 * through the insert's foreign-key KEY SHARE, held the member while the delete held the admin, and
 * each waited for the other (40P01). `assign_fee` now locks both profiles in id order up front, so
 * the two serialize: the assignment commits, then the delete runs and nulls `assigned_by`.
 */

import { dbAdmin } from "@playa-os/db/client";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { deleteOrgProfile } from "../members/delete-profile";
import { applyAdminPaymentOperation } from "./admin";
import { randomUUID } from "node:crypto";

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn() }));

const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_EVENT_QUERY_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_EVENT_QUERY_TESTS=1 only with an isolated local Supabase database");
}
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 3, prepare: false }) : null;

const YEAR = 2043;
// The deadlock needs the delete to take the admin before the member: admin < member in uuid order.
const [admin, member] = [randomUUID(), randomUUID()].sort() as [string, string];
const ids = { org: randomUUID(), admin, member, tier: randomUUID() };

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

/** True when `value`, or any error or cause inside it, is a Postgres deadlock (40P01). */
function isDeadlock(value: unknown, seen = new Set<unknown>()): boolean {
  if (!value || typeof value !== "object" || seen.has(value)) return false;
  seen.add(value);
  const record = value as Record<string, unknown>;
  if (record.code === "40P01" || /deadlock detected/.test(String(record.message ?? ""))) return true;
  return Object.getOwnPropertyNames(value).some((key) => isDeadlock(record[key], seen));
}

/** Resolve once `count` backends wait on a lock; fail well inside the 5 s test timeout. */
async function waitForLockWaiters(count: number, timeoutMs = 2_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const [row] = await sql()<{ waiting: number }[]>`
      SELECT count(*)::int AS waiting FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock'`;
    if ((row?.waiting ?? 0) >= count) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`Fewer than ${count} backends waited on a lock`);
}

describe.skipIf(!client)("assign_fee vs deleting the acting admin (integration)", () => {
  beforeAll(async () => {
    await sql().begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${ids.org}, 'Assign vs delete', ${`assign-delete-${ids.org}`})`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
        VALUES (${ids.admin}, ${ids.org}, ${ids.admin.slice(0, 12)}, 'admin', 'active')`;
      // The admin referred the member, so deleting the admin also locks the member.
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status, referred_by_user_id)
        VALUES (${ids.member}, ${ids.org}, ${ids.member.slice(0, 12)}, 'member', 'active', ${ids.admin})`;
      await tx`INSERT INTO public.fee_tiers (id, org_id, event_id, name, display_name, amount, year)
        VALUES (${ids.tier}, ${ids.org}, NULL, 'base_dues', 'Base', 500, ${YEAR})`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.fee_assignments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.fee_tiers WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it("serializes with the delete instead of deadlocking: the fee stands, its assigned_by nulled", async () => {
    // Arrange: the holder inserts a conflicting fee row and keeps it uncommitted, so assign_fee
    // parks at its own insert after taking its profile locks.
    const holder = await sql().reserve();
    try {
      await holder`BEGIN`;
      await holder`INSERT INTO public.fee_assignments (org_id, user_id, event_id, year, fee_tier_id, fee_type)
        VALUES (${ids.org}, ${ids.member}, NULL, ${YEAR}, ${ids.tier}, 'base')`;

      // Act: assign_fee queues on the holder's row; the admin delete queues behind assign_fee.
      const assign = applyAdminPaymentOperation(ids.org, ids.admin, {
        action: "assign_fee",
        memberId: ids.member,
        feeTierId: ids.tier,
        feeType: "base",
      }).then(
        () => null,
        (error: unknown) => error,
      );
      await waitForLockWaiters(1);
      const removal = deleteOrgProfile(dbAdmin, ids.org, ids.admin).then(
        () => null,
        (error: unknown) => error,
      );
      await waitForLockWaiters(2);
      await holder`ROLLBACK`;

      // Assert: no deadlock, and one consistent outcome: the assignment, then the delete.
      const [assignError, removalError] = await Promise.all([assign, removal]);
      const { logError } = await import("@playa-os/portal-infra/errors/logger");
      const deadlocks = [assignError, removalError, ...vi.mocked(logError).mock.calls.flat()].filter((value) =>
        isDeadlock(value),
      );
      expect(deadlocks).toEqual([]);
      expect(assignError).toBeNull();
      expect(removalError).toBeNull();
      const fees = await sql()<{ fee_tier_id: string; assigned_by: string | null }[]>`
        SELECT fee_tier_id, assigned_by FROM public.fee_assignments
        WHERE org_id = ${ids.org} AND user_id = ${ids.member}`;
      expect(fees).toEqual([{ fee_tier_id: ids.tier, assigned_by: null }]);
      const remaining = await sql()<{ id: string; referred_by_user_id: string | null }[]>`
        SELECT id, referred_by_user_id FROM public.profiles WHERE org_id = ${ids.org}`;
      expect(remaining).toEqual([{ id: ids.member, referred_by_user_id: null }]);
    } finally {
      await holder`ROLLBACK`.catch(() => undefined);
      holder.release();
    }
  });
});
