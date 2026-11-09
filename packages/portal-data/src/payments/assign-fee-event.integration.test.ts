// @vitest-environment node

/**
 * Regression: assigning an event fee tier through the admin finance operation must write an event
 * assignment (event_id set) that event_user_payment_status counts. It used to upsert an annual
 * (event_id NULL) row, which every event projection ignores (ADR-129, ADR-132). Two events in the
 * same year must not see each other's assignment.
 */

import { dbAdmin } from "@playa-os/db/client";
import { shelters } from "@playa-os/db/schema";
import { EventReadOnlyError } from "@playa-os/portal-infra/errors";
import { and, eq } from "drizzle-orm";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { calculateMemberFees, isFeeTierNotFoundError, updateMemberFees } from "../services/fee-calculator";
import { updateAdminCampSettings } from "../settings/admin";
import { applyAdminShelterOperation } from "../shelters/admin-operations";
import { lockShelterFeeProfile } from "../shelters/profile-lock";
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
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 2, prepare: false }) : null;

const YEAR = 2038;
const ids = {
  org: randomUUID(),
  admin: randomUUID(),
  member: randomUUID(),
  event: randomUUID(),
  otherEvent: randomUUID(),
  eventTier: randomUUID(),
};

async function statusRow(eventId: string) {
  if (!client) throw new Error("no client");
  const [row] = await client`SELECT amount_owed, payment_status FROM public.event_user_payment_status
    WHERE org_id = ${ids.org} AND event_id = ${eventId} AND user_id = ${ids.member}`;
  return row;
}

describe.skipIf(!client)("assign_fee with an event fee tier (integration)", () => {
  beforeAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${ids.org}, 'Assign event fee', ${`assign-event-fee-${ids.org}`})`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status) VALUES
        (${ids.admin}, ${ids.org}, ${ids.admin.slice(0, 12)}, 'admin', 'active'),
        (${ids.member}, ${ids.org}, ${ids.member.slice(0, 12)}, 'member', 'active')`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, start_date) VALUES
        (${ids.event}, ${ids.org}, ${`burn-${ids.event}`}, 'Burn', ${`${YEAR}-08-25`}),
        (${ids.otherEvent}, ${ids.org}, ${`retreat-${ids.otherEvent}`}, 'Retreat', ${`${YEAR}-04-10`})`;
      await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status) VALUES
        (${ids.org}, ${ids.event}, ${ids.member}, 'confirmed'),
        (${ids.org}, ${ids.otherEvent}, ${ids.member}, 'confirmed')`;
      await tx`INSERT INTO public.fee_tiers (id, org_id, event_id, name, display_name, amount, year)
        VALUES (${ids.eventTier}, ${ids.org}, ${ids.event}, 'base_dues', 'Burn dues', 400, ${YEAR})`;
    });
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

  it("writes an event assignment that only that event's payment status counts", async () => {
    if (!client) return;
    await applyAdminPaymentOperation(ids.org, ids.admin, {
      action: "assign_fee",
      memberId: ids.member,
      feeTierId: ids.eventTier,
      feeType: "base",
    });

    const assignments = await client`SELECT event_id, year FROM public.fee_assignments
      WHERE org_id = ${ids.org} AND user_id = ${ids.member}`;
    expect(assignments).toEqual([{ event_id: ids.event, year: null }]);

    expect(await statusRow(ids.event)).toMatchObject({ amount_owed: "400.00", payment_status: "unpaid" });
    const other = await statusRow(ids.otherEvent);
    expect(other?.amount_owed ?? null).toBeNull();
  });

  it("reassigning the same tier updates the event assignment instead of adding a row", async () => {
    if (!client) return;
    await applyAdminPaymentOperation(
      ids.org,
      ids.admin,
      { action: "assign_fee", memberId: ids.member, feeTierId: ids.eventTier, feeType: "base" },
      { year: YEAR, eventId: ids.event },
    );
    const [{ count }] = await client`SELECT count(*)::int AS count FROM public.fee_assignments
      WHERE org_id = ${ids.org} AND user_id = ${ids.member}`;
    expect(count).toBe(1);
  });
});

/**
 * playa-0i3qp.11.3.17: the fee writer, calculator and shared shelter transfer bill the shelter's
 * scope, never the clock. An event-A RV transfer moves the add-on within event A only; an annual
 * transfer leaves event rows alone; an event amperage change re-tiers the event row. The event-A
 * rv_30amp tier carries `year = YEAR` on purpose, so the annual lookups' `event_id IS NULL` is what
 * keeps it out of the annual path. Own org, users and client: the block above ends its client.
 */
const shelterClient =
  requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 2, prepare: false }) : null;
const s = {
  org: randomUUID(),
  oldOwner: randomUUID(),
  newOwner: randomUUID(),
  eventA: randomUUID(),
  eventB: randomUUID(),
  tierA30: randomUUID(),
  tierA50: randomUUID(),
  tierB30: randomUUID(),
  tierAnnual30: randomUUID(),
  eventShelter: randomUUID(),
  annualShelter: randomUUID(),
};

async function addonRows(userId: string) {
  if (!shelterClient) throw new Error("no client");
  return shelterClient`SELECT event_id, year, fee_tier_id FROM public.fee_assignments
    WHERE org_id = ${s.org} AND user_id = ${userId} AND fee_type = 'addon'
    ORDER BY event_id NULLS LAST, fee_tier_id`;
}

describe.skipIf(!shelterClient)("shelter RV add-on fee follows the shelter's scope (integration)", () => {
  beforeAll(async () => {
    if (!shelterClient) return;
    await shelterClient.begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${s.org}, 'Shelter fee scope', ${`shelter-fee-scope-${s.org}`})`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status) VALUES
        (${s.oldOwner}, ${s.org}, ${s.oldOwner.slice(0, 12)}, 'member', 'active'),
        (${s.newOwner}, ${s.org}, ${s.newOwner.slice(0, 12)}, 'member', 'active')`;
      await tx`INSERT INTO public.events
        (id, org_id, slug, name, status, start_date, end_date, timezone, published_at) VALUES
        (${s.eventA}, ${s.org}, ${`burn-${s.eventA}`}, 'Burn', 'published', ${`${YEAR}-08-25`}, ${`${YEAR}-09-01`}, 'UTC', now()),
        (${s.eventB}, ${s.org}, ${`retreat-${s.eventB}`}, 'Retreat', 'published', ${`${YEAR}-04-10`}, ${`${YEAR}-04-12`}, 'UTC', now())`;
      await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status, attendance_response) VALUES
        (${s.org}, ${s.eventA}, ${s.oldOwner}, 'confirmed', 'attending'),
        (${s.org}, ${s.eventA}, ${s.newOwner}, 'confirmed', 'attending'),
        (${s.org}, ${s.eventB}, ${s.oldOwner}, 'confirmed', 'attending'),
        (${s.org}, ${s.eventB}, ${s.newOwner}, 'confirmed', 'attending')`;
      await tx`INSERT INTO public.fee_tiers (id, org_id, event_id, name, display_name, amount, year) VALUES
        (${s.tierA30}, ${s.org}, ${s.eventA}, 'rv_30amp', 'Burn RV 30A', 150, ${YEAR}),
        (${s.tierA50}, ${s.org}, ${s.eventA}, 'rv_50amp', 'Burn RV 50A', 250, NULL),
        (${s.tierB30}, ${s.org}, ${s.eventB}, 'rv_30amp', 'Retreat RV 30A', 90, NULL),
        (${s.tierAnnual30}, ${s.org}, NULL, 'rv_30amp', 'Annual RV 30A', 120, ${YEAR})`;
      await tx`INSERT INTO public.shelters
        (id, org_id, event_id, year, shelter_type, rv_amperage, max_occupants, owner_user_id) VALUES
        (${s.eventShelter}, ${s.org}, ${s.eventA}, NULL, 'rv', 30, 2, ${s.oldOwner}),
        (${s.annualShelter}, ${s.org}, NULL, ${YEAR}, 'rv', 30, 2, ${s.oldOwner})`;
      await tx`INSERT INTO public.shelter_assignments (org_id, shelter_id, event_id, user_id, is_owner, status) VALUES
        (${s.org}, ${s.eventShelter}, ${s.eventA}, ${s.oldOwner}, true, 'confirmed'),
        (${s.org}, ${s.eventShelter}, ${s.eventA}, ${s.newOwner}, false, 'confirmed'),
        (${s.org}, ${s.annualShelter}, NULL, ${s.oldOwner}, true, 'confirmed'),
        (${s.org}, ${s.annualShelter}, NULL, ${s.newOwner}, false, 'confirmed')`;
      await tx`INSERT INTO public.fee_assignments (org_id, user_id, event_id, year, fee_tier_id, fee_type) VALUES
        (${s.org}, ${s.oldOwner}, ${s.eventA}, NULL, ${s.tierA30}, 'addon'),
        (${s.org}, ${s.oldOwner}, ${s.eventB}, NULL, ${s.tierB30}, 'addon'),
        (${s.org}, ${s.oldOwner}, NULL, ${YEAR}, ${s.tierAnnual30}, 'addon')`;
    });
  });

  afterAll(async () => {
    if (!shelterClient) return;
    await shelterClient.begin(async (tx) => {
      await tx`DELETE FROM public.fee_assignments WHERE org_id = ${s.org}`;
      await tx`DELETE FROM public.shelter_assignments WHERE org_id = ${s.org}`;
      await tx`DELETE FROM public.shelters WHERE org_id = ${s.org}`;
      await tx`DELETE FROM public.fee_tiers WHERE org_id = ${s.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${s.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${s.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${s.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${s.org}`;
    });
    await shelterClient.end();
  });

  it("an event-A RV transfer moves the add-on to the new owner in event A only", async () => {
    if (!shelterClient) return;
    await applyAdminShelterOperation(
      s.org,
      { action: "transfer", shelterId: s.eventShelter, newOwnerUserId: s.newOwner },
      { eventId: s.eventA, year: YEAR },
    );

    expect(await addonRows(s.oldOwner)).toEqual([
      { event_id: s.eventB, year: null, fee_tier_id: s.tierB30 },
      { event_id: null, year: YEAR, fee_tier_id: s.tierAnnual30 },
    ]);
    expect(await addonRows(s.newOwner)).toEqual([{ event_id: s.eventA, year: null, fee_tier_id: s.tierA30 }]);
    const [shelter] = await shelterClient`SELECT owner_user_id, rv_dues_payer_user_id FROM public.shelters
      WHERE org_id = ${s.org} AND id = ${s.eventShelter}`;
    expect(shelter).toEqual({ owner_user_id: s.newOwner, rv_dues_payer_user_id: null });
  });

  it("an event amperage change re-tiers the event row: event_id set, year NULL, one row", async () => {
    if (!shelterClient) return;
    const scope = { year: YEAR, eventId: s.eventA };
    const fees = await calculateMemberFees(s.newOwner, "rv", 50, null, undefined, { orgId: s.org, scope });
    expect(fees.feeTierId).toBe(s.tierA50);

    await updateMemberFees(s.newOwner, fees.feeTierId, fees.discountCodeId, "addon", { orgId: s.org, scope });

    const rows = await shelterClient`SELECT event_id, year, fee_tier_id FROM public.fee_assignments
      WHERE org_id = ${s.org} AND user_id = ${s.newOwner} AND fee_type = 'addon' AND event_id = ${s.eventA}`;
    expect(rows).toEqual([{ event_id: s.eventA, year: null, fee_tier_id: s.tierA50 }]);
  });

  it("the annual lookup returns the annual tier, never an event tier carrying the same year", async () => {
    if (!shelterClient) return;
    const fees = await calculateMemberFees(s.newOwner, "rv", 30, null, undefined, {
      orgId: s.org,
      scope: { year: YEAR },
    });
    expect(fees.feeTierId).toBe(s.tierAnnual30);
  });

  it("an annual transfer writes the scope year and leaves every event row untouched", async () => {
    if (!shelterClient) return;
    const eventRowsBefore = await shelterClient`SELECT user_id, event_id, year, fee_tier_id FROM public.fee_assignments
      WHERE org_id = ${s.org} AND event_id IS NOT NULL ORDER BY user_id, event_id`;

    await applyAdminShelterOperation(
      s.org,
      { action: "transfer", shelterId: s.annualShelter, newOwnerUserId: s.newOwner },
      { year: YEAR },
    );

    const eventRowsAfter = await shelterClient`SELECT user_id, event_id, year, fee_tier_id FROM public.fee_assignments
      WHERE org_id = ${s.org} AND event_id IS NOT NULL ORDER BY user_id, event_id`;
    expect(eventRowsAfter).toEqual(eventRowsBefore);
    const annual = await shelterClient`SELECT user_id, year, fee_tier_id FROM public.fee_assignments
      WHERE org_id = ${s.org} AND event_id IS NULL AND fee_type = 'addon'`;
    expect(annual).toEqual([{ user_id: s.newOwner, year: YEAR, fee_tier_id: s.tierAnnual30 }]);
  });

  it("refuses an event with no matching RV tier, naming the tier and the event", async () => {
    if (!shelterClient) return;
    const error = await calculateMemberFees(s.newOwner, "rv", 50, null, undefined, {
      orgId: s.org,
      scope: { year: YEAR, eventId: s.eventB },
    }).catch((e: unknown) => e);
    expect(isFeeTierNotFoundError(error)).toBe(true);
    expect((error as Error).message).toContain('"rv_50amp"');
    expect((error as Error).message).toContain("Retreat");
  });
});

/**
 * Lock order between admin shelter fee work and a member's own shelter edit (playa-0i3qp.11.3.17).
 *
 * `updateOwnedShelter` holds the shelter FOR UPDATE and then inserts its RV payer's add-on fee, whose
 * foreign key takes FOR KEY SHARE on the payer's profile. Admin fee work (the amperage edit and the
 * shared transfer) locks a member's profile first and the shelters second. If that profile lock were
 * FOR UPDATE it would block the KEY SHARE, each side would wait on the other, and Postgres would
 * abort one (40P01). `lockShelterFeeProfile` takes FOR NO KEY UPDATE, which KEY SHARE does not wait on.
 *
 * The member's side is played by raw SQL in a held transaction, so the interleaving is fixed: the
 * admin side is started only once the raw side holds the shelter, and the KEY SHARE is taken only
 * once the admin side is queued behind it.
 */
const lockClient = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 3, prepare: false }) : null;
const d = {
  org: randomUUID(),
  owner: randomUUID(),
  payer: randomUUID(),
  bystander: randomUUID(),
  tierAnnual30: randomUUID(),
  ownerShelter: randomUUID(),
  paidShelter: randomUUID(),
  noAmpShelter: randomUUID(),
};

/** Resolve once another backend is blocked by `blockerPid`. */
async function waitForBlockedBy(blockerPid: number, timeoutMs = 5_000) {
  if (!lockClient) throw new Error("no client");
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const [row] = await lockClient<{ waiting: number }[]>`
      SELECT count(*)::int AS waiting FROM pg_stat_activity
      WHERE ${blockerPid}::int = ANY(pg_blocking_pids(pid))`;
    if ((row?.waiting ?? 0) > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`No backend became blocked by ${blockerPid} within ${timeoutMs}ms`);
}

/**
 * Hold `shelterId` FOR UPDATE as the member's edit does, start `adminSide`, wait until it queues
 * behind that lock, then take the payer FOR KEY SHARE as the fee INSERT's foreign key does.
 */
async function raceMemberEdit(shelterId: string, adminSide: () => Promise<unknown>) {
  if (!lockClient) throw new Error("no client");
  let admin: Promise<unknown> | undefined;
  const member = lockClient.begin(async (tx) => {
    const [{ pid }] = await tx<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
    await tx`SET LOCAL lock_timeout = '3s'`;
    await tx`SELECT id FROM public.shelters WHERE org_id = ${d.org} AND id = ${shelterId} FOR UPDATE`;
    admin = adminSide();
    admin.catch(() => undefined);
    await waitForBlockedBy(pid);
    await tx`SELECT id FROM public.profiles WHERE org_id = ${d.org} AND id = ${d.payer} FOR KEY SHARE`;
  });
  return Promise.allSettled([member, member.then(() => admin)]);
}

/** "fulfilled", or the rejection's SQLSTATE (40P01 is a deadlock), so a failure names its cause. */
function outcome(result: PromiseSettledResult<unknown>): string {
  if (result.status === "fulfilled") return "fulfilled";
  const reason = result.reason as { code?: string; message?: string };
  return reason.code ?? reason.message ?? "rejected";
}

describe.skipIf(!lockClient)("admin shelter fee locks never deadlock a member's own shelter edit (integration)", () => {
  beforeAll(async () => {
    if (!lockClient) return;
    await lockClient.begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${d.org}, 'Shelter fee locks', ${`shelter-fee-locks-${d.org}`})`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status) VALUES
        (${d.owner}, ${d.org}, ${d.owner.slice(0, 12)}, 'member', 'active'),
        (${d.payer}, ${d.org}, ${d.payer.slice(0, 12)}, 'member', 'active'),
        (${d.bystander}, ${d.org}, ${d.bystander.slice(0, 12)}, 'member', 'active')`;
      await tx`INSERT INTO public.fee_tiers (id, org_id, event_id, name, display_name, amount, year) VALUES
        (${d.tierAnnual30}, ${d.org}, NULL, 'rv_30amp', 'Annual RV 30A', 120, ${YEAR})`;
      await tx`INSERT INTO public.shelters
        (id, org_id, event_id, year, shelter_type, rv_amperage, max_occupants, owner_user_id, rv_dues_payer_user_id) VALUES
        (${d.ownerShelter}, ${d.org}, NULL, ${YEAR}, 'rv', 30, 3, ${d.owner}, NULL),
        (${d.paidShelter}, ${d.org}, NULL, ${YEAR}, 'rv', 30, 3, ${d.owner}, ${d.payer}),
        (${d.noAmpShelter}, ${d.org}, NULL, ${YEAR}, 'rv', NULL, 3, ${d.owner}, ${d.owner})`;
      await tx`INSERT INTO public.shelter_assignments (org_id, shelter_id, event_id, user_id, is_owner, status) VALUES
        (${d.org}, ${d.ownerShelter}, NULL, ${d.owner}, true, 'confirmed'),
        (${d.org}, ${d.ownerShelter}, NULL, ${d.payer}, false, 'confirmed'),
        (${d.org}, ${d.paidShelter}, NULL, ${d.owner}, true, 'confirmed'),
        (${d.org}, ${d.noAmpShelter}, NULL, ${d.owner}, true, 'confirmed'),
        (${d.org}, ${d.noAmpShelter}, NULL, ${d.bystander}, false, 'confirmed')`;
      await tx`INSERT INTO public.fee_assignments (org_id, user_id, event_id, year, fee_tier_id, fee_type) VALUES
        (${d.org}, ${d.owner}, NULL, ${YEAR}, ${d.tierAnnual30}, 'addon')`;
    });
  });

  afterAll(async () => {
    if (!lockClient) return;
    await lockClient.begin(async (tx) => {
      await tx`DELETE FROM public.fee_assignments WHERE org_id = ${d.org}`;
      await tx`DELETE FROM public.shelter_assignments WHERE org_id = ${d.org}`;
      await tx`DELETE FROM public.shelters WHERE org_id = ${d.org}`;
      await tx`DELETE FROM public.fee_tiers WHERE org_id = ${d.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${d.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${d.org}`;
    });
    await lockClient.end();
  });

  it("the amperage edit's payer lock lets the member's fee INSERT through (no 40P01)", async () => {
    if (!lockClient) return;
    // The amperage edit's sequence: the payer's profile, then the shelter (actions.ts updateShelter).
    const amperageEdit = () =>
      dbAdmin.transaction(async (tx) => {
        await lockShelterFeeProfile(tx, d.org, d.payer);
        await tx
          .select({ id: shelters.id })
          .from(shelters)
          .where(and(eq(shelters.orgId, d.org), eq(shelters.id, d.paidShelter)))
          .for("update");
      });

    const [member, admin] = await raceMemberEdit(d.paidShelter, amperageEdit);

    expect(outcome(member)).toBe("fulfilled");
    expect(outcome(admin)).toBe("fulfilled");
  });

  it("an RV transfer with no amperage keeps the old owner's fee and the payer", async () => {
    if (!lockClient) return;
    await applyAdminShelterOperation(
      d.org,
      { action: "transfer", shelterId: d.noAmpShelter, newOwnerUserId: d.bystander },
      { year: YEAR },
    );

    const fees = await lockClient`SELECT user_id, year, fee_tier_id FROM public.fee_assignments
      WHERE org_id = ${d.org} AND fee_type = 'addon'`;
    expect(fees).toEqual([{ user_id: d.owner, year: YEAR, fee_tier_id: d.tierAnnual30 }]);
    const [shelter] = await lockClient`SELECT owner_user_id, rv_dues_payer_user_id FROM public.shelters
      WHERE org_id = ${d.org} AND id = ${d.noAmpShelter}`;
    expect(shelter).toEqual({ owner_user_id: d.bystander, rv_dues_payer_user_id: d.owner });
  });

  it("a transfer to the member being billed is not deadlocked by that member's fee INSERT (no 40P01)", async () => {
    if (!lockClient) return;
    // The transfer locks the new owner's profile, then every shelter in the scope.
    const transfer = () =>
      applyAdminShelterOperation(
        d.org,
        { action: "transfer", shelterId: d.ownerShelter, newOwnerUserId: d.payer },
        { year: YEAR },
      );

    const [member, admin] = await raceMemberEdit(d.paidShelter, transfer);

    expect(outcome(member)).toBe("fulfilled");
    expect(outcome(admin)).toBe("fulfilled");
    const [shelter] = await lockClient`SELECT owner_user_id FROM public.shelters
      WHERE org_id = ${d.org} AND id = ${d.ownerShelter}`;
    expect(shelter).toEqual({ owner_user_id: d.payer });
  });
});

/**
 * playa-0i3qp.11.2.42: a fee tier edit locks the tier FOR NO KEY UPDATE, then holds its event FOR
 * SHARE until commit (ADR-132). An archive in flight holds the event row, so an edit started during
 * it waits, then reads `archived` and is refused. Without the in-transaction check the edit would not
 * wait at all and would rewrite an archived event's tier. Own org and client: the blocks above end
 * theirs.
 */
const archiveClient =
  requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 3, prepare: false }) : null;
const a = { org: randomUUID(), admin: randomUUID(), event: randomUUID(), tier: randomUUID() };

async function tierRow() {
  if (!archiveClient) throw new Error("no client");
  const [row] = await archiveClient<{ display_name: string; amount: string }[]>`
    SELECT display_name, amount FROM public.fee_tiers WHERE org_id = ${a.org} AND id = ${a.tier}`;
  return row;
}

/** Under Vitest's 5s test timeout, so a write that never waits fails with this message. */
async function waitForArchiveBlocking(blockerPid: number, timeoutMs = 3_000) {
  if (!archiveClient) throw new Error("no client");
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const [row] = await archiveClient<{ waiting: number }[]>`
      SELECT count(*)::int AS waiting FROM pg_stat_activity
      WHERE ${blockerPid}::int = ANY(pg_blocking_pids(pid))`;
    if ((row?.waiting ?? 0) > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`No backend became blocked by ${blockerPid} within ${timeoutMs}ms`);
}

describe.skipIf(!archiveClient)("fee tier edit during an event archive (integration)", () => {
  beforeAll(async () => {
    if (!archiveClient) return;
    await archiveClient.begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${a.org}, 'Fee tier archive', ${`fee-tier-archive-${a.org}`})`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
        VALUES (${a.admin}, ${a.org}, ${a.admin.slice(0, 12)}, 'admin', 'active')`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, start_date)
        VALUES (${a.event}, ${a.org}, ${`burn-${a.event}`}, 'Burn', ${`${YEAR}-08-25`})`;
      await tx`INSERT INTO public.fee_tiers (id, org_id, event_id, name, display_name, amount, year)
        VALUES (${a.tier}, ${a.org}, ${a.event}, 'base_dues', 'Burn dues', 400, ${YEAR})`;
    });
  });

  afterAll(async () => {
    if (!archiveClient) return;
    await archiveClient.begin(async (tx) => {
      await tx`DELETE FROM public.fee_tiers WHERE org_id = ${a.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${a.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${a.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${a.org}`;
    });
    await archiveClient.end();
  });

  it("makes an edit started during an archive wait, then refuses it and leaves the tier unchanged", async () => {
    if (!archiveClient) return;
    let edit: Promise<unknown> | undefined;
    await archiveClient.begin(async (tx) => {
      const [{ pid }] = await tx<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await tx`UPDATE public.events SET status = 'archived' WHERE org_id = ${a.org} AND id = ${a.event}`;
      edit = updateAdminCampSettings(
        a.org,
        a.admin,
        { action: "fee_tier", id: a.tier, displayName: "Renamed", amount: 999 },
        { year: YEAR, eventId: a.event },
      );
      // Observe the rejection now, so it is not unhandled while the archive commits.
      edit.catch(() => undefined);
      await waitForArchiveBlocking(pid);
    });

    await expect(edit).rejects.toBeInstanceOf(EventReadOnlyError);
    expect(await tierRow()).toEqual({ display_name: "Burn dues", amount: "400.00" });
  });
});
