// @vitest-environment node

/**
 * Integration test: the summer-camp event helpers answer only for an org the caller belongs to
 * (playa-0i3qp.11.114, `*_summer_camp_event_helpers_require_caller_in_org.sql`).
 *
 * summer_camp_event_in_org / summer_camp_event_open_in_org are SECURITY DEFINER and executable by
 * authenticated through /rest/v1/rpc. Without a caller check, any signed-in user could ask whether
 * another camp's event exists and is open. The RSVP policies that call them must keep passing.
 *
 * Every fixture lives in one transaction that always rolls back. Run via `pnpm test:rls`.
 */

import postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";

import { randomUUID } from "node:crypto";

const required = !!process.env.REQUIRE_RLS_TESTS;
const databaseUrl = process.env.DATABASE_URL;
if (required && !databaseUrl) throw new Error("Summer-camp helper tests need an isolated DATABASE_URL");
const client = required && databaseUrl ? postgres(databaseUrl, { max: 2, prepare: false }) : null;
const rollback = new Error("summer-camp helper fixture rollback");

afterAll(async () => {
  await client?.end();
});

type Tx = postgres.TransactionSql;

interface Caller {
  sub: string;
  orgId: string;
  profileId: string;
}

/** Switch the transaction to an authenticated request carrying these claims. */
async function actAs(tx: Tx, caller: Caller): Promise<void> {
  await tx`RESET ROLE`;
  await tx`SELECT set_config('request.jwt.claims', ${JSON.stringify({
    sub: caller.sub,
    role: "authenticated",
    org_id: caller.orgId,
    profile_id: caller.profileId,
  })}, true)`;
  await tx`SET LOCAL ROLE authenticated`;
}

async function helpers(tx: Tx, eventId: string, orgId: string): Promise<{ in_org: boolean; open_in_org: boolean }> {
  const [row] = await tx<{ in_org: boolean; open_in_org: boolean }[]>`
    SELECT public.summer_camp_event_in_org(${eventId}, ${orgId}) AS in_org,
      public.summer_camp_event_open_in_org(${eventId}, ${orgId}) AS open_in_org`;
  if (!row) throw new Error("helper probe returned no row");
  return row;
}

describe.skipIf(!required)("summer-camp event helpers require the caller in the org (playa-0i3qp.11.114)", () => {
  it("refuses another camp's event and keeps the RSVP policies passing for the event's own camp", async () => {
    if (!client) throw new Error("Missing isolated runtime database");
    const ids = {
      orgA: randomUUID(),
      orgB: randomUUID(),
      userA: randomUUID(),
      userB: randomUUID(),
      userBAdmin: randomUUID(),
      memberA: randomUUID(),
      memberB: randomUUID(),
      adminB: randomUUID(),
      openEvent: randomUUID(),
      closedEvent: randomUUID(),
    };
    const memberA: Caller = { sub: ids.userA, orgId: ids.orgA, profileId: ids.memberA };
    const memberB: Caller = { sub: ids.userB, orgId: ids.orgB, profileId: ids.memberB };
    const adminB: Caller = { sub: ids.userBAdmin, orgId: ids.orgB, profileId: ids.adminB };

    try {
      await client.begin(async (tx) => {
        await tx`INSERT INTO organizations (id, name, slug) VALUES
          (${ids.orgA}, 'Summer helpers A', ${`summer-helpers-a-${ids.orgA}`}),
          (${ids.orgB}, 'Summer helpers B', ${`summer-helpers-b-${ids.orgB}`})`;
        await tx`INSERT INTO auth.users (id, email) VALUES
          (${ids.userA}, ${`summer-a-${ids.userA}@helpers.invalid`}),
          (${ids.userB}, ${`summer-b-${ids.userB}@helpers.invalid`}),
          (${ids.userBAdmin}, ${`summer-b-admin-${ids.userBAdmin}@helpers.invalid`})`;
        await tx`INSERT INTO profiles (id, org_id, supabase_user_id, referral_code, role, status, first_name, last_name) VALUES
          (${ids.memberA}, ${ids.orgA}, ${ids.userA}, ${`sa${ids.memberA.slice(0, 8)}`}, 'member', 'active', 'Ada', ''),
          (${ids.memberB}, ${ids.orgB}, ${ids.userB}, ${`sb${ids.memberB.slice(0, 8)}`}, 'member', 'active', 'Bea', ''),
          (${ids.adminB}, ${ids.orgB}, ${ids.userBAdmin}, ${`sc${ids.adminB.slice(0, 8)}`}, 'admin', 'active', 'Cal', '')`;
        await tx`INSERT INTO summer_camp_events (id, org_id, name, year, start_date, end_date, is_active) VALUES
          (${ids.openEvent}, ${ids.orgB}, 'Work weekend', 2091, '2091-06-01', '2091-06-03', true),
          (${ids.closedEvent}, ${ids.orgB}, 'Past weekend', 2090, '2090-06-01', '2090-06-03', false)`;

        // Another camp's member learns nothing about org B's events.
        await actAs(tx, memberA);
        expect(await helpers(tx, ids.openEvent, ids.orgB)).toEqual({ in_org: false, open_in_org: false });
        // The check is keyed on the caller's profile, not on a claimed org_id.
        await actAs(tx, { ...memberA, orgId: ids.orgB });
        expect(await helpers(tx, ids.openEvent, ids.orgB)).toEqual({ in_org: false, open_in_org: false });

        // The event's own camp still gets real answers.
        await actAs(tx, memberB);
        expect(await helpers(tx, ids.openEvent, ids.orgB)).toEqual({ in_org: true, open_in_org: true });
        expect(await helpers(tx, ids.closedEvent, ids.orgB)).toEqual({ in_org: true, open_in_org: false });

        // summer_camp_rsvps_insert_own (open_in_org) and _update_own (in_org) still pass.
        const [rsvp] = await tx<{ id: string }[]>`
          INSERT INTO summer_camp_rsvps (org_id, user_id, event_id)
          VALUES (${ids.orgB}, ${ids.memberB}, ${ids.openEvent}) RETURNING id`;
        expect(rsvp?.id).toBeTruthy();
        expect(
          await tx`UPDATE summer_camp_rsvps SET status = 'confirmed' WHERE id = ${rsvp?.id ?? ""} RETURNING status`,
        ).toEqual([{ status: "confirmed" }]);
        // A member cannot RSVP to a closed event.
        await expect(
          tx.savepoint(
            (sp) => sp`INSERT INTO summer_camp_rsvps (org_id, user_id, event_id)
              VALUES (${ids.orgB}, ${ids.memberB}, ${ids.closedEvent})`,
          ),
        ).rejects.toMatchObject({ code: "42501" });

        // summer_camp_rsvps_admin_all (in_org) still passes, including for a closed event.
        await actAs(tx, adminB);
        expect(
          await tx`INSERT INTO summer_camp_rsvps (org_id, user_id, event_id)
            VALUES (${ids.orgB}, ${ids.memberB}, ${ids.closedEvent}) RETURNING event_id`,
        ).toEqual([{ event_id: ids.closedEvent }]);

        // No caller, no answer: a session without a sub gets false from both.
        await tx`RESET ROLE`;
        await tx`SELECT set_config('request.jwt.claims', '{}', true)`;
        await tx`SET LOCAL ROLE authenticated`;
        expect(await helpers(tx, ids.openEvent, ids.orgB)).toEqual({ in_org: false, open_in_org: false });
        await tx`RESET ROLE`;
        await tx`SET LOCAL ROLE service_role`;
        expect(await helpers(tx, ids.openEvent, ids.orgB)).toEqual({ in_org: false, open_in_org: false });

        throw rollback;
      });
    } catch (error) {
      if (error !== rollback) throw error;
    }
  });
});
