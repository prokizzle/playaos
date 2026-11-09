// @vitest-environment node

/**
 * playa-0i3qp.11.2.25 (#2339 review): a member's shelter create checks for a conflicting event
 * RV add-on, then writes its own. An admin `assign_fee` that commits a different add-on between
 * the two must not be overwritten:
 *
 * - `insertEventFeeAssignmentIfAbsent` never overwrites a row, waits for a concurrent insert of the
 *   same key, and returns the tier the row holds, so the create can refuse (409) and roll back.
 * - `assign_fee` takes the org, then the member's profile NO KEY UPDATE, the lock the shelter
 *   create holds across its check and write, so the two serialize.
 */

import { dbAdmin } from "@playa-os/db/client";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { insertEventFeeAssignmentIfAbsent } from "../services/fee-assignment-updater";
import { applyAdminPaymentOperation } from "./admin";
import { randomUUID } from "node:crypto";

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

const YEAR = 2042;
const ids = {
  org: randomUUID(),
  admin: randomUUID(),
  member: randomUUID(),
  event: randomUUID(),
  /** The tier the member's shelter create bills. */
  memberTier: randomUUID(),
  /** The tier the admin assigns. */
  adminTier: randomUUID(),
};

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

async function addonTiers() {
  return (
    await sql()<{ fee_tier_id: string }[]>`
      SELECT fee_tier_id FROM public.fee_assignments
      WHERE org_id = ${ids.org} AND event_id = ${ids.event} AND user_id = ${ids.member} AND fee_type = 'addon'`
  ).map((row) => row.fee_tier_id);
}

const memberWrite = () =>
  dbAdmin.transaction((tx) =>
    insertEventFeeAssignmentIfAbsent(tx, {
      userId: ids.member,
      feeTierId: ids.memberTier,
      feeType: "addon",
      orgId: ids.org,
      eventId: ids.event,
    }),
  );

const adminAssign = () =>
  applyAdminPaymentOperation(ids.org, ids.admin, {
    action: "assign_fee",
    memberId: ids.member,
    feeTierId: ids.adminTier,
    feeType: "addon",
  });

/** Resolve once another backend is blocked by `blockerPid`; fail well inside the 5 s test timeout. */
async function waitForBlockedBy(blockerPid: number, timeoutMs = 2_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const [row] = await sql()<{ waiting: number }[]>`
      SELECT count(*)::int AS waiting FROM pg_stat_activity
      WHERE ${blockerPid}::int = ANY(pg_blocking_pids(pid))`;
    if ((row?.waiting ?? 0) >= 1) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("No backend blocked on the holder");
}

describe.skipIf(!client)("event RV add-on: shelter create vs admin assign_fee (integration)", () => {
  beforeAll(async () => {
    await sql().begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${ids.org}, 'Add-on race', ${`addon-race-${ids.org}`})`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status) VALUES
        (${ids.admin}, ${ids.org}, ${ids.admin.slice(0, 12)}, 'admin', 'active'),
        (${ids.member}, ${ids.org}, ${ids.member.slice(0, 12)}, 'member', 'active')`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, start_date)
        VALUES (${ids.event}, ${ids.org}, ${`burn-${ids.event}`}, 'Burn', ${`${YEAR}-08-25`})`;
      await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status)
        VALUES (${ids.org}, ${ids.event}, ${ids.member}, 'confirmed')`;
      await tx`INSERT INTO public.fee_tiers (id, org_id, event_id, name, display_name, amount, year) VALUES
        (${ids.memberTier}, ${ids.org}, ${ids.event}, 'rv_30amp', 'Burn RV 30A', 150, NULL),
        (${ids.adminTier}, ${ids.org}, ${ids.event}, 'rv_50amp', 'Burn RV 50A', 250, NULL)`;
    });
  });

  beforeEach(async () => {
    await sql()`DELETE FROM public.fee_assignments WHERE org_id = ${ids.org}`;
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.fee_assignments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.fee_tiers WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it("writes the member's add-on when none exists", async () => {
    await expect(memberWrite()).resolves.toBe(ids.memberTier);
    expect(await addonTiers()).toEqual([ids.memberTier]);
  });

  it("does not overwrite an add-on the admin committed after the check, and reports its tier", async () => {
    await adminAssign();

    await expect(memberWrite()).resolves.toBe(ids.adminTier);
    expect(await addonTiers()).toEqual([ids.adminTier]);
  });

  it("waits for a concurrent add-on insert, then reports that tier instead of overwriting it", async () => {
    // Arrange: the holder inserts the admin's add-on and keeps it uncommitted.
    const holder = await sql().reserve();
    try {
      await holder`BEGIN`;
      const [{ pid }] = await holder<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await holder`INSERT INTO public.fee_assignments (org_id, user_id, event_id, year, fee_tier_id, fee_type)
        VALUES (${ids.org}, ${ids.member}, ${ids.event}, NULL, ${ids.adminTier}, 'addon')`;

      // Act: the member's write queues on the unique key behind the holder.
      const write = memberWrite();
      write.catch(() => undefined);
      await waitForBlockedBy(pid);
      await holder`COMMIT`;

      // Assert: it saw the committed row, did nothing, and reports the admin's tier.
      await expect(write).resolves.toBe(ids.adminTier);
      expect(await addonTiers()).toEqual([ids.adminTier]);
    } finally {
      await holder`ROLLBACK`.catch(() => undefined);
      holder.release();
    }
  });

  it("assign_fee waits for a shelter create holding the member's profile, then applies", async () => {
    // Arrange: the holder stands in for a shelter create, which holds the member's profile
    // NO KEY UPDATE (lockShelterProfiles) from its add-on check through its write.
    const holder = await sql().reserve();
    try {
      await holder`BEGIN`;
      const [{ pid }] = await holder<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await holder`SELECT id FROM public.profiles WHERE id = ${ids.member} FOR NO KEY UPDATE`;

      // Act: assign_fee queues on the profile, so it cannot land between the check and the write.
      const assign = adminAssign();
      assign.catch(() => undefined);
      await waitForBlockedBy(pid);
      await holder`INSERT INTO public.fee_assignments (org_id, user_id, event_id, year, fee_tier_id, fee_type)
        VALUES (${ids.org}, ${ids.member}, ${ids.event}, NULL, ${ids.memberTier}, 'addon')`;
      expect(
        (
          await holder<{ fee_tier_id: string }[]>`SELECT fee_tier_id FROM public.fee_assignments
        WHERE org_id = ${ids.org} AND user_id = ${ids.member} AND fee_type = 'addon'`
        ).map((r) => r.fee_tier_id),
      ).toEqual([ids.memberTier]);
      await holder`COMMIT`;

      // Assert: the admin's assignment runs after the create and is the one that stands.
      await expect(assign).resolves.toMatchObject({ success: true });
      expect(await addonTiers()).toEqual([ids.adminTier]);
    } finally {
      await holder`ROLLBACK`.catch(() => undefined);
      holder.release();
    }
  });
});
