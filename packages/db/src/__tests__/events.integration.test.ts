// @vitest-environment node
import { getTableConfig } from "drizzle-orm/pg-core";
import postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";

import { campParticipationDetails, eventParticipationRoles, eventParticipations } from "../schema/event-participation";
import { eventPhases, events } from "../schema/events";
import { randomUUID } from "node:crypto";

const required = !!process.env.REQUIRE_RLS_TESTS;
const databaseUrl = process.env.DATABASE_URL;
if (required && !databaseUrl) throw new Error("Event runtime tests require an isolated DATABASE_URL");
const client = required && databaseUrl ? postgres(databaseUrl, { max: 1, prepare: false }) : null;
const rollback = new Error("event-fixture-rollback");

const ids = {
  orgA: randomUUID(),
  orgB: randomUUID(),
  adminA: randomUUID(),
  memberA: randomUUID(),
  adminB: randomUUID(),
  draft: randomUUID(),
  main: randomUUID(),
  regional: randomUUID(),
  third: randomUUID(),
  foreign: randomUUID(),
};

async function fixture(run: (tx: postgres.TransactionSql) => Promise<void>) {
  if (!client) throw new Error("Missing isolated runtime database");
  try {
    await client.begin(async (tx) => {
      await tx`INSERT INTO organizations (id, name, slug) VALUES
        (${ids.orgA}, 'Event fixture A', ${`event-it-a-${ids.orgA}`}),
        (${ids.orgB}, 'Event fixture B', ${`event-it-b-${ids.orgB}`})`;
      await tx`INSERT INTO auth.users (id, email) VALUES
        (${ids.adminA}, ${`admin-a-${ids.adminA}@events.invalid`}),
        (${ids.memberA}, ${`member-a-${ids.memberA}@events.invalid`}),
        (${ids.adminB}, ${`admin-b-${ids.adminB}@events.invalid`})`;
      await tx`INSERT INTO profiles (id, org_id, supabase_user_id, referral_code, role, status) VALUES
        (${ids.adminA}, ${ids.orgA}, ${ids.adminA}, ${ids.adminA.slice(0, 12)}, 'admin', 'active'),
        (${ids.memberA}, ${ids.orgA}, ${ids.memberA}, ${ids.memberA.slice(0, 12)}, 'member', 'active'),
        (${ids.adminB}, ${ids.orgB}, ${ids.adminB}, ${ids.adminB.slice(0, 12)}, 'admin', 'active')`;
      await tx`INSERT INTO camp_years (org_id, year, status) VALUES (${ids.orgA}, 2027, 'active')`;
      await tx`INSERT INTO events (id, org_id, slug, name) VALUES
        (${ids.draft}, ${ids.orgA}, 'draft', 'Incomplete planning')`;
      await tx`INSERT INTO events (id, org_id, slug, name, status, start_date, end_date, timezone) VALUES
        (${ids.main}, ${ids.orgA}, 'main', 'New Year event', 'published', '2027-12-31', '2028-01-02', 'America/New_York'),
        (${ids.regional}, ${ids.orgA}, 'regional', 'Regional event', 'published', '2027-03-01', '2027-03-02', 'UTC'),
        (${ids.third}, ${ids.orgA}, 'third', 'Community fundraiser', 'published', '2027-06-01', '2027-06-01', 'America/Chicago'),
        (${ids.foreign}, ${ids.orgB}, 'main', 'Another org event', 'published', '2027-12-31', '2028-01-02', 'UTC')`;
      await tx`INSERT INTO event_phases (org_id, event_id, key, label, start_date, end_date)
        VALUES (${ids.orgA}, ${ids.main}, 'setup', 'Setup', '2027-12-28', '2027-12-30')`;
      await run(tx);
      throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  }
}

async function session(tx: postgres.TransactionSql, sub: string) {
  await tx`SET LOCAL ROLE authenticated`;
  await tx`SELECT set_config('request.jwt.claims', ${JSON.stringify({ sub, role: "authenticated" })}, true)`;
}

afterAll(async () => {
  await client?.end();
});

describe.skipIf(!required)("canonical events in PostgreSQL", () => {
  it("keeps Drizzle composite FK column order aligned with the actual database", async () => {
    await fixture(async (tx) => {
      for (const table of [
        events,
        eventPhases,
        eventParticipations,
        campParticipationDetails,
        eventParticipationRoles,
      ]) {
        for (const foreignKey of getTableConfig(table).foreignKeys) {
          const reference = foreignKey.reference();
          const columns = await tx`SELECT local_column.attname AS local_name, target_column.attname AS target_name
            FROM pg_constraint c
            CROSS JOIN LATERAL unnest(c.conkey, c.confkey) WITH ORDINALITY AS pair(local_num, target_num, position)
            JOIN pg_attribute local_column ON local_column.attrelid = c.conrelid
              AND local_column.attnum = pair.local_num
            JOIN pg_attribute target_column ON target_column.attrelid = c.confrelid
              AND target_column.attnum = pair.target_num
            WHERE c.conname = ${foreignKey.getName()} ORDER BY pair.position`;
          expect(columns).toEqual(
            reference.columns.map((column, index) => ({
              local_name: column.name,
              target_name: reference.foreignColumns[index].name,
            })),
          );
        }
      }
    });
  });

  it("supports concurrent same-year and New Year events without altering the legacy active year", async () => {
    await fixture(async (tx) => {
      const events = await tx`SELECT id, start_date::text, end_date::text FROM events
        WHERE org_id = ${ids.orgA} AND status = 'published'`;
      expect(events).toHaveLength(3);
      expect(events.find((row) => row.id === ids.main)).toMatchObject({
        start_date: "2027-12-31",
        end_date: "2028-01-02",
      });
      expect(await tx`SELECT year, status FROM camp_years WHERE org_id = ${ids.orgA}`).toMatchObject([
        { year: 2027, status: "active" },
      ]);
    });
  });

  it("keeps incomplete drafts distinct from published events and supports explicit early setup", async () => {
    await fixture(async (tx) => {
      expect(await tx`SELECT timezone, start_date FROM events WHERE id = ${ids.draft}`).toMatchObject([
        { timezone: null, start_date: null },
      ]);
      expect(await tx`SELECT start_date::text FROM event_phases WHERE event_id = ${ids.main}`).toMatchObject([
        { start_date: "2027-12-28" },
      ]);
    });
  });

  it.each([
    ["missing publication metadata", "UPDATE events SET status = 'published' WHERE id = $1", "draft"],
    ["inverted dates", "UPDATE events SET end_date = '2027-01-01' WHERE id = $1", "main"],
    ["unknown timezone", "UPDATE events SET timezone = 'Not/A-Timezone' WHERE id = $1", "main"],
    ["invalid lifecycle", "UPDATE events SET status = 'active' WHERE id = $1", "main"],
    ["zero capacity", "UPDATE events SET capacity = 0 WHERE id = $1", "main"],
    ["partial reference", "UPDATE events SET reference_source = 'festival' WHERE id = $1", "main"],
    ["self predecessor", "UPDATE events SET source_event_id = id WHERE id = $1", "main"],
    [
      "inverted registration instants",
      "UPDATE events SET registration_opens_at = '2027-01-01 09:00Z', registration_closes_at = '2027-01-01 10:00+02' WHERE id = $1",
      "main",
    ],
  ] as const)("rejects %s at the database boundary", async (_label, query, key) => {
    await fixture(async (tx) => {
      await expect(tx.unsafe(query, [ids[key]])).rejects.toMatchObject({ code: "23514" });
    });
  });

  it.each([{ value: [] }, { value: { ShiftScheduling: "false" } }, { value: { ShiftScheduling: null } }])(
    "rejects non-boolean override maps $value",
    async ({ value }) => {
      await fixture(async (tx) => {
        await expect(
          tx`UPDATE events SET feature_overrides = ${tx.json(value)} WHERE id = ${ids.main}`,
        ).rejects.toMatchObject({ code: "23514" });
      });
    },
  );

  it("allows explicit module overrides and optional reference context", async () => {
    await fixture(async (tx) => {
      await tx`UPDATE events SET feature_overrides = '{"ShiftScheduling":false}'::jsonb,
        reference_source = 'festival', reference_id = 'synthetic-edition', source_event_id = ${ids.draft}
        WHERE id = ${ids.main}`;
      expect(await tx`SELECT source_event_id FROM events WHERE id = ${ids.main}`).toMatchObject([
        { source_event_id: ids.draft },
      ]);
    });
  });

  it("rejects a predecessor in another organization", async () => {
    await fixture(async (tx) => {
      await expect(tx`UPDATE events SET source_event_id = ${ids.foreign} WHERE id = ${ids.main}`).rejects.toMatchObject(
        { code: "23503" },
      );
    });
  });

  it("rejects a phase attached to another organization's event", async () => {
    await fixture(async (tx) => {
      await expect(tx`INSERT INTO event_phases (org_id, event_id, key, label, start_date, end_date)
        VALUES (${ids.orgB}, ${ids.main}, 'setup', 'Setup', '2027-12-28', '2027-12-30')`).rejects.toMatchObject({
        code: "23503",
      });
    });
  });

  it("does not reuse an event slug inside an organization", async () => {
    await fixture(async (tx) => {
      await expect(
        tx`INSERT INTO events (org_id, slug, name) VALUES (${ids.orgA}, 'main', 'Duplicate')`,
      ).rejects.toMatchObject({ code: "23505" });
    });
  });

  it("scopes admin metadata reads by actual session sub without an org_id claim", async () => {
    await fixture(async (tx) => {
      await session(tx, ids.adminA);
      const events = await tx`SELECT id FROM events`;
      expect(events.map((row) => row.id).sort()).toEqual([ids.draft, ids.main, ids.regional, ids.third].sort());
      expect(await tx`SELECT event_id FROM event_phases`).toMatchObject([{ event_id: ids.main }]);
    });
  });

  it("does not expose early event metadata to ordinary members", async () => {
    await fixture(async (tx) => {
      await session(tx, ids.memberA);
      expect(await tx`SELECT id FROM events`).toHaveLength(0);
      expect(await tx`SELECT id FROM event_phases`).toHaveLength(0);
    });
  });

  it("keeps browser writes revoked even for organization administrators", async () => {
    await fixture(async (tx) => {
      await session(tx, ids.adminA);
      await expect(tx`UPDATE events SET name = 'Browser write' WHERE id = ${ids.main}`).rejects.toMatchObject({
        code: "42501",
      });
    });
  });

  it("does not grant anonymous reads", async () => {
    await fixture(async (tx) => {
      await tx`SET LOCAL ROLE anon`;
      await expect(tx`SELECT id FROM events`).rejects.toMatchObject({ code: "42501" });
    });
  });

  it("scopes participation, roles and camp details to the participant or org admin", async () => {
    await fixture(async (tx) => {
      const participationId = randomUUID();
      await tx`INSERT INTO event_participations (id, org_id, event_id, profile_id, status, attendance_response)
        VALUES (${participationId}, ${ids.orgA}, ${ids.main}, ${ids.memberA}, 'confirmed', 'attending')`;
      await tx`INSERT INTO event_participation_roles (org_id, event_id, participation_id, role)
        VALUES (${ids.orgA}, ${ids.main}, ${participationId}, 'volunteer')`;
      await tx`INSERT INTO camp_participation_details (org_id, event_id, participation_id, is_build_crew, ticket_status)
        VALUES (${ids.orgA}, ${ids.main}, ${participationId}, true, 'have_ticket')`;

      await session(tx, ids.memberA);
      expect(await tx`SELECT id FROM event_participations`).toMatchObject([{ id: participationId }]);
      expect(await tx`SELECT role FROM event_participation_roles`).toMatchObject([{ role: "volunteer" }]);
      expect(await tx`SELECT ticket_status FROM camp_participation_details`).toMatchObject([
        { ticket_status: "have_ticket" },
      ]);
      expect(
        await tx`SELECT has_table_privilege(current_user, 'public.event_participations', 'INSERT') AS can_insert`,
      ).toMatchObject([{ can_insert: false }]);

      await session(tx, ids.adminA);
      expect(await tx`SELECT id FROM event_participations`).toHaveLength(1);
    });
  });

  it("keeps one profile's participation independent across multiple events", async () => {
    await fixture(async (tx) => {
      await tx`INSERT INTO event_participations (org_id, event_id, profile_id, status)
        VALUES
          (${ids.orgA}, ${ids.main}, ${ids.memberA}, 'pending'),
          (${ids.orgA}, ${ids.regional}, ${ids.memberA}, 'confirmed'),
          (${ids.orgA}, ${ids.third}, ${ids.memberA}, 'pending')`;
      await tx`UPDATE event_participations SET status = 'declined'
        WHERE org_id = ${ids.orgA} AND event_id = ${ids.main} AND profile_id = ${ids.memberA}`;

      expect(
        await tx`SELECT event_id, status FROM event_participations WHERE org_id = ${ids.orgA} AND profile_id = ${ids.memberA} ORDER BY event_id`,
      ).toHaveLength(3);
      expect(await tx`SELECT status FROM event_participations WHERE event_id = ${ids.regional}`).toMatchObject([
        { status: "confirmed" },
      ]);
      expect(await tx`SELECT status FROM event_participations WHERE event_id = ${ids.third}`).toMatchObject([
        { status: "pending" },
      ]);
      expect(await tx`SELECT role FROM profiles WHERE id = ${ids.memberA}`).toMatchObject([{ role: "member" }]);
      expect(await tx`SELECT count(*)::int AS count FROM camp_participation_details`).toMatchObject([{ count: 0 }]);
    });
  });

  it("rejects participation and camp details that cross organization or event boundaries", async () => {
    await fixture(async (tx) => {
      await expect(tx`INSERT INTO event_participations (org_id, event_id, profile_id)
        VALUES (${ids.orgA}, ${ids.foreign}, ${ids.memberA})`).rejects.toMatchObject({ code: "23503" });
    });
  });

  it("rejects a profile reference from another organization", async () => {
    await fixture(async (tx) => {
      await expect(tx`INSERT INTO event_participations (org_id, event_id, profile_id)
        VALUES (${ids.orgB}, ${ids.foreign}, ${ids.memberA})`).rejects.toMatchObject({ code: "23503" });
    });
  });

  it("rejects camp details attached to a different event than their participation", async () => {
    await fixture(async (tx) => {
      const participationId = randomUUID();
      await tx`INSERT INTO event_participations (id, org_id, event_id, profile_id)
        VALUES (${participationId}, ${ids.orgA}, ${ids.main}, ${ids.memberA})`;
      await expect(tx`INSERT INTO camp_participation_details (org_id, event_id, participation_id)
        VALUES (${ids.orgA}, ${ids.regional}, ${participationId})`).rejects.toMatchObject({ code: "23503" });
    });
  });

  it("enforces the typed camp logistics enums in Postgres", async () => {
    await fixture(async (tx) => {
      const participationId = randomUUID();
      await tx`INSERT INTO event_participations (id, org_id, event_id, profile_id)
        VALUES (${participationId}, ${ids.orgA}, ${ids.main}, ${ids.memberA})`;
      await expect(tx`INSERT INTO camp_participation_details (org_id, event_id, participation_id, transport_mode)
        VALUES (${ids.orgA}, ${ids.main}, ${participationId}, 'teleporter')`).rejects.toMatchObject({ code: "22P02" });
    });
  });

  it("removes event participation and its details when a camp profile is deleted", async () => {
    await fixture(async (tx) => {
      const participationId = randomUUID();
      await tx`INSERT INTO event_participations (id, org_id, event_id, profile_id)
        VALUES (${participationId}, ${ids.orgA}, ${ids.main}, ${ids.memberA})`;
      await tx`INSERT INTO event_participation_roles (org_id, event_id, participation_id, role)
        VALUES (${ids.orgA}, ${ids.main}, ${participationId}, 'volunteer')`;
      await tx`INSERT INTO camp_participation_details (org_id, event_id, participation_id)
        VALUES (${ids.orgA}, ${ids.main}, ${participationId})`;

      await tx`DELETE FROM profiles WHERE org_id = ${ids.orgA} AND id = ${ids.memberA}`;

      expect(await tx`SELECT id FROM event_participations WHERE id = ${participationId}`).toHaveLength(0);
      expect(
        await tx`SELECT role FROM event_participation_roles WHERE participation_id = ${participationId}`,
      ).toHaveLength(0);
      expect(
        await tx`SELECT participation_id FROM camp_participation_details WHERE participation_id = ${participationId}`,
      ).toHaveLength(0);
    });
  });
});
