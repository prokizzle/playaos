// @vitest-environment node
import { getTableConfig } from "drizzle-orm/pg-core";
import postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";

import { adminTeamMembers, adminTeams } from "../schema/admin-teams";
import {
  applicationAuditLogs,
  applicationMessages,
  applicationNotes,
  applicationScores,
  applications,
  applicationWorkflowDeliveries,
  publicApplicationSubmissionReceipts,
} from "../schema/applications";
import { bikeInventory, bikeRentals, bikeTypes } from "../schema/bikes";
import { importantDates } from "../schema/camp-years";
import { documentReminders, documentSignatures, documents } from "../schema/documents";
import { emailBroadcasts } from "../schema/email";
import { campParticipationDetails, eventParticipationRoles, eventParticipations } from "../schema/event-participation";
import { eventPhases, events } from "../schema/events";
import { interviewBookings, interviewBookingTokens } from "../schema/interviews";
import { inventoryItems } from "../schema/inventory";
import { kitchenBriefingSends } from "../schema/kitchen";
import { meetingDateOptions, meetingRsvps, meetings } from "../schema/meetings";
import {
  discountCodeEvents,
  discountCodes,
  discountsApplied,
  duesCollections,
  duesPayments,
  feeAssignments,
  feeTiers,
  payments,
  pricingWindows,
  scholarships,
} from "../schema/payments";
import { reminderSends } from "../schema/reminders";
import { sapAllocations, sapAssignments, sapDayAllocations } from "../schema/sap";
import { shelterAssignments, shelterPayerRequests, shelters } from "../schema/shelters";
import { shiftSignups, shifts, shiftTypes } from "../schema/shifts";
import { shoppingItems } from "../schema/shopping";
import { taskComments } from "../schema/tasks";
import { budgetItems, vendorPayments, vendorQuotes, vendors } from "../schema/vendors";
import { givebutterWidgets } from "../schema/webhooks-integrations";
import { withLegacyAnnualSeed } from "../testing/legacy-annual-seed";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

const required = !!process.env.REQUIRE_RLS_TESTS;
const databaseUrl = process.env.DATABASE_URL;
if (required && !databaseUrl) throw new Error("Event runtime tests require an isolated DATABASE_URL");
const client = required && databaseUrl ? postgres(databaseUrl, { max: 4, prepare: false }) : null;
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
      await withLegacyAnnualSeed(
        tx,
        (s) => s`INSERT INTO camp_years (org_id, year, status) VALUES (${ids.orgA}, 2027, 'active')`,
      );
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

interface SignatureParents {
  orgId: string;
  userId: string;
  applicationId: string;
  documentId: string;
  eventA: string;
  eventB: string;
}

async function withCommittedSignatureParents(
  run: (parents: SignatureParents) => Promise<void>,
  applicationEventId: (parents: SignatureParents) => string | null = (parents) => parents.eventA,
) {
  if (!client) throw new Error("Missing isolated runtime database");
  const parents = {
    orgId: randomUUID(),
    userId: randomUUID(),
    applicationId: randomUUID(),
    documentId: randomUUID(),
    eventA: randomUUID(),
    eventB: randomUUID(),
  };
  const slug = `event-race-${parents.orgId}`;

  await client.begin(async (tx) => {
    await tx`INSERT INTO organizations (id, name, slug) VALUES (${parents.orgId}, 'Signature race fixture', ${slug})`;
    await tx`INSERT INTO auth.users (id, email) VALUES (${parents.userId}, ${`signature-${parents.userId}@events.invalid`})`;
    await tx`INSERT INTO profiles (id, org_id, supabase_user_id, referral_code, role, status)
      VALUES (${parents.userId}, ${parents.orgId}, ${parents.userId}, ${parents.userId.slice(0, 12)}, 'admin', 'active')`;
    await tx`INSERT INTO events (id, org_id, slug, name, status, start_date, end_date, timezone) VALUES
      (${parents.eventA}, ${parents.orgId}, 'event-a', 'Event A', 'published', '2027-01-01', '2027-01-02', 'UTC'),
      (${parents.eventB}, ${parents.orgId}, 'event-b', 'Event B', 'published', '2027-02-01', '2027-02-02', 'UTC')`;
    await tx`INSERT INTO applications (id, org_id, event_id, user_id, year)
      VALUES (${parents.applicationId}, ${parents.orgId}, ${applicationEventId(parents)}, ${parents.userId}, 2027)`;
    await tx`INSERT INTO documents (id, org_id, name, document_type, year)
      VALUES (${parents.documentId}, ${parents.orgId}, 'Reusable waiver', 'waiver', 2027)`;
  });

  try {
    await run(parents);
  } finally {
    await client.begin(async (tx) => {
      await tx`DELETE FROM document_signatures WHERE org_id = ${parents.orgId}`;
      await tx`DELETE FROM applications WHERE org_id = ${parents.orgId}`;
      await tx`DELETE FROM documents WHERE org_id = ${parents.orgId}`;
      await tx`DELETE FROM events WHERE org_id = ${parents.orgId}`;
      await tx`DELETE FROM profiles WHERE id = ${parents.userId}`;
      await tx`DELETE FROM auth.users WHERE id = ${parents.userId}`;
      await tx`DELETE FROM organizations WHERE id = ${parents.orgId}`;
    });
  }
}

async function withCommittedBikeRaceParents(
  run: (parents: {
    orgId: string;
    userId: string;
    eventA: string;
    eventB: string;
    bikeId: string;
    typeId: string;
  }) => Promise<void>,
) {
  if (!client) throw new Error("Missing isolated runtime database");
  const parents = {
    orgId: randomUUID(),
    userId: randomUUID(),
    eventA: randomUUID(),
    eventB: randomUUID(),
    bikeId: randomUUID(),
    typeId: randomUUID(),
  };
  await client.begin(async (tx) => {
    await tx`INSERT INTO organizations (id, name, slug) VALUES (${parents.orgId}, 'Bike race fixture', ${`bike-race-${parents.orgId}`})`;
    await tx`INSERT INTO auth.users (id, email) VALUES (${parents.userId}, ${`bike-race-${parents.userId}@events.invalid`})`;
    await tx`INSERT INTO profiles (id, org_id, supabase_user_id, referral_code, role, status)
      VALUES (${parents.userId}, ${parents.orgId}, ${parents.userId}, ${parents.userId.slice(0, 12)}, 'admin', 'active')`;
    await tx`INSERT INTO events (id, org_id, slug, name, status, start_date, end_date, timezone) VALUES
      (${parents.eventA}, ${parents.orgId}, 'event-a', 'Event A', 'published', '2027-01-01', '2027-01-02', 'UTC'),
      (${parents.eventB}, ${parents.orgId}, 'event-b', 'Event B', 'published', '2027-03-10', '2027-03-11', 'UTC')`;
    await tx`INSERT INTO event_participations (org_id, event_id, profile_id, status) VALUES
      (${parents.orgId}, ${parents.eventA}, ${parents.userId}, 'confirmed'),
      (${parents.orgId}, ${parents.eventB}, ${parents.userId}, 'confirmed')`;
    await tx`INSERT INTO bike_types (id, org_id, name) VALUES (${parents.typeId}, ${parents.orgId}, 'Race bike')`;
    await tx`INSERT INTO bike_inventory (id, org_id, bike_id, type_id)
      VALUES (${parents.bikeId}, ${parents.orgId}, ${`bike-${parents.bikeId}`}, ${parents.typeId})`;
    await tx`INSERT INTO bike_rentals (org_id, event_id, member_id, bike_id, type_id, status)
      VALUES (${parents.orgId}, ${parents.eventB}, ${parents.userId}, ${parents.bikeId}, ${parents.typeId}, 'reserved')`;
  });
  try {
    await run(parents);
  } finally {
    await client.begin(async (tx) => {
      await tx`DELETE FROM bike_rentals WHERE org_id = ${parents.orgId}`;
      await tx`DELETE FROM event_phases WHERE org_id = ${parents.orgId}`;
      await tx`DELETE FROM bike_inventory WHERE org_id = ${parents.orgId}`;
      await tx`DELETE FROM bike_types WHERE org_id = ${parents.orgId}`;
      await tx`DELETE FROM event_participations WHERE org_id = ${parents.orgId}`;
      await tx`DELETE FROM events WHERE org_id = ${parents.orgId}`;
      await tx`DELETE FROM profiles WHERE id = ${parents.userId}`;
      await tx`DELETE FROM auth.users WHERE id = ${parents.userId}`;
      await tx`DELETE FROM organizations WHERE id = ${parents.orgId}`;
    });
  }
}

async function session(tx: postgres.TransactionSql, sub: string, orgId?: string) {
  await tx`SET LOCAL ROLE authenticated`;
  await tx`SELECT set_config(
    'request.jwt.claims',
    ${JSON.stringify({ sub, role: "authenticated", ...(orgId ? { org_id: orgId } : {}) })},
    true
  )`;
}

async function seedShiftRows(tx: postgres.TransactionSql) {
  const typeId = randomUUID();
  const mainShiftId = randomUUID();
  const regionalShiftId = randomUUID();
  await tx`INSERT INTO shift_types (id, org_id, name) VALUES (${typeId}, ${ids.orgA}, 'General')`;
  await tx`INSERT INTO shifts (id, org_id, event_id, shift_type_id, shift_date, year)
    VALUES
      (${mainShiftId}, ${ids.orgA}, ${ids.main}, ${typeId}, '2027-12-31', 2027),
      (${regionalShiftId}, ${ids.orgA}, ${ids.regional}, ${typeId}, '2027-03-01', 2027)`;
  return { mainShiftId, regionalShiftId };
}

async function seedMeetingRows(tx: postgres.TransactionSql) {
  const mainMeetingId = randomUUID();
  const regionalMeetingId = randomUUID();
  const mainOptionId = randomUUID();
  const regionalOptionId = randomUUID();
  await tx`INSERT INTO meetings (id, org_id, event_id, title, year)
    VALUES
      (${mainMeetingId}, ${ids.orgA}, ${ids.main}, 'Main event briefing', 2027),
      (${regionalMeetingId}, ${ids.orgA}, ${ids.regional}, 'Regional briefing', 2027)`;
  await tx`INSERT INTO meeting_date_options (id, org_id, meeting_id, starts_at)
    VALUES
      (${mainOptionId}, ${ids.orgA}, ${mainMeetingId}, '2027-12-30T12:00:00Z'),
      (${regionalOptionId}, ${ids.orgA}, ${regionalMeetingId}, '2027-02-28T12:00:00Z')`;
  return { mainMeetingId, mainOptionId, regionalOptionId };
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
        applications,
        publicApplicationSubmissionReceipts,
        applicationAuditLogs,
        applicationNotes,
        applicationScores,
        applicationMessages,
        applicationWorkflowDeliveries,
        interviewBookingTokens,
        interviewBookings,
        documents,
        documentReminders,
        documentSignatures,
        adminTeams,
        adminTeamMembers,
        importantDates,
        emailBroadcasts,
        shiftTypes,
        shifts,
        shiftSignups,
        meetings,
        meetingDateOptions,
        meetingRsvps,
        shelters,
        shelterAssignments,
        shelterPayerRequests,
        sapAllocations,
        sapAssignments,
        sapDayAllocations,
        bikeTypes,
        bikeInventory,
        bikeRentals,
        inventoryItems,
        shoppingItems,
        taskComments,
        feeTiers,
        payments,
        duesCollections,
        duesPayments,
        feeAssignments,
        discountCodes,
        discountCodeEvents,
        discountsApplied,
        scholarships,
        pricingWindows,
        budgetItems,
        vendors,
        vendorQuotes,
        vendorPayments,
        givebutterWidgets,
        reminderSends,
        kitchenBriefingSends,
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
          expect(columns, `${getTableConfig(table).name}.${foreignKey.getName()}`).toEqual(
            reference.columns.map((column, index) => ({
              local_name: column.name,
              target_name: reference.foreignColumns[index].name,
            })),
          );
        }
      }
    });
    // One catalog query per foreign key across ~60 tables; the 10s default times out on a loaded machine.
  }, 60_000);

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

  it("allows shift signups and meeting RSVPs for the matching event", async () => {
    await fixture(async (tx) => {
      await tx`INSERT INTO event_participations (org_id, event_id, profile_id, status)
        VALUES (${ids.orgA}, ${ids.main}, ${ids.memberA}, 'confirmed')`;
      const { mainShiftId } = await seedShiftRows(tx);
      const { mainMeetingId, mainOptionId } = await seedMeetingRows(tx);
      await tx`INSERT INTO shift_signups (org_id, shift_id, user_id)
        VALUES (${ids.orgA}, ${mainShiftId}, ${ids.memberA})`;
      await tx`INSERT INTO meeting_rsvps (org_id, meeting_id, date_option_id, user_id)
        VALUES (${ids.orgA}, ${mainMeetingId}, ${mainOptionId}, ${ids.memberA})`;
      expect(await tx`SELECT event_id FROM shift_signups WHERE shift_id = ${mainShiftId}`).toMatchObject([
        { event_id: ids.main },
      ]);
      expect(await tx`SELECT event_id FROM meeting_date_options WHERE id = ${mainOptionId}`).toMatchObject([
        { event_id: ids.main },
      ]);
      expect(await tx`SELECT event_id FROM meeting_rsvps WHERE meeting_id = ${mainMeetingId}`).toMatchObject([
        { event_id: ids.main },
      ]);
    });
  });

  it("rejects shift signups for a different event than their shift", async () => {
    await fixture(async (tx) => {
      await tx`INSERT INTO event_participations (org_id, event_id, profile_id, status)
        VALUES (${ids.orgA}, ${ids.main}, ${ids.memberA}, 'confirmed')`;
      const { mainShiftId } = await seedShiftRows(tx);
      await expect(tx`INSERT INTO shift_signups (org_id, event_id, shift_id, user_id)
        VALUES (${ids.orgA}, ${ids.regional}, ${mainShiftId}, ${ids.memberA})`).rejects.toMatchObject({
        code: "23503",
      });
    });
  });

  it("requires shift signup profiles to participate in that event", async () => {
    await fixture(async (tx) => {
      const { regionalShiftId } = await seedShiftRows(tx);
      await expect(tx`INSERT INTO shift_signups (org_id, event_id, shift_id, user_id)
        VALUES (${ids.orgA}, ${ids.regional}, ${regionalShiftId}, ${ids.memberA})`).rejects.toMatchObject({
        code: "23503",
      });
    });
  });

  it("rejects legacy shift and meeting children that reference another org", async () => {
    await fixture(async (tx) => {
      const { mainShiftId } = await seedShiftRows(tx);
      const { mainMeetingId, mainOptionId } = await seedMeetingRows(tx);

      await expect(
        tx.savepoint(
          (sp) => sp`INSERT INTO shift_signups (org_id, shift_id, user_id)
          VALUES (${ids.orgB}, ${mainShiftId}, ${ids.adminB})`,
        ),
      ).rejects.toMatchObject({ code: "23503" });
      await expect(
        tx.savepoint(
          (sp) => sp`INSERT INTO meeting_date_options (org_id, meeting_id, starts_at)
          VALUES (${ids.orgB}, ${mainMeetingId}, '2027-03-01T12:00:00Z')`,
        ),
      ).rejects.toMatchObject({ code: "23503" });
      await expect(
        tx.savepoint(
          (sp) => sp`INSERT INTO meeting_rsvps (org_id, meeting_id, date_option_id, user_id)
          VALUES (${ids.orgB}, ${mainMeetingId}, ${mainOptionId}, ${ids.adminB})`,
        ),
      ).rejects.toMatchObject({ code: "23503" });
    });
  });

  it("rejects meeting RSVPs for a date option in another event", async () => {
    await fixture(async (tx) => {
      await tx`INSERT INTO event_participations (org_id, event_id, profile_id, status)
        VALUES (${ids.orgA}, ${ids.main}, ${ids.memberA}, 'confirmed')`;
      const { mainMeetingId, regionalOptionId } = await seedMeetingRows(tx);
      await expect(tx`INSERT INTO meeting_rsvps (org_id, event_id, meeting_id, date_option_id, user_id)
        VALUES (${ids.orgA}, ${ids.main}, ${mainMeetingId}, ${regionalOptionId}, ${ids.memberA})`).rejects.toMatchObject(
        {
          code: "23503",
        },
      );
    });
  });

  it("rejects legacy meeting RSVPs that use another meeting's event date option", async () => {
    await fixture(async (tx) => {
      const legacyMeetingId = randomUUID();
      const legacyOptionId = randomUUID();
      const { regionalOptionId } = await seedMeetingRows(tx);
      await tx`INSERT INTO meetings (id, org_id, year, title)
        VALUES (${legacyMeetingId}, ${ids.orgA}, 2027, 'Legacy meeting')`;
      await tx`INSERT INTO meeting_date_options (id, org_id, meeting_id, starts_at)
        VALUES (${legacyOptionId}, ${ids.orgA}, ${legacyMeetingId}, '2027-02-01T12:00:00Z')`;

      const legacyRsvp = await tx`INSERT INTO meeting_rsvps (org_id, meeting_id, date_option_id, user_id)
        VALUES (${ids.orgA}, ${legacyMeetingId}, ${legacyOptionId}, ${ids.adminA}) RETURNING id`;
      await expect(
        tx.savepoint(
          (sp) => sp`UPDATE meeting_rsvps SET date_option_id = ${regionalOptionId}
        WHERE id = ${legacyRsvp[0].id}`,
        ),
      ).rejects.toMatchObject({ code: "23503" });
      await expect(
        tx.savepoint(
          (sp) => sp`INSERT INTO meeting_rsvps (org_id, meeting_id, date_option_id, user_id)
        VALUES (${ids.orgA}, ${legacyMeetingId}, ${regionalOptionId}, ${ids.adminA})`,
        ),
      ).rejects.toMatchObject({
        code: "23503",
      });
    });
  });

  it("allows one profile to apply to multiple same-year events while preserving legacy uniqueness", async () => {
    await fixture(async (tx) => {
      await tx`INSERT INTO applications (org_id, event_id, user_id, year) VALUES
        (${ids.orgA}, ${ids.main}, ${ids.memberA}, 2027),
        (${ids.orgA}, ${ids.regional}, ${ids.memberA}, 2027)`;
      expect(await tx`SELECT id FROM applications WHERE user_id = ${ids.memberA}`).toHaveLength(2);
      await tx`INSERT INTO applications (org_id, event_id, user_id, year)
        VALUES (${ids.orgA}, ${ids.third}, ${ids.memberA}, 2027)`;
      expect(await tx`SELECT id FROM applications WHERE user_id = ${ids.memberA}`).toHaveLength(3);
    });
  });

  it("keeps legacy application uniqueness while new rows use event identity", async () => {
    await fixture(async (tx) => {
      await tx`INSERT INTO applications (org_id, user_id, year) VALUES (${ids.orgA}, ${ids.adminA}, 2027)`;
      await expect(tx`INSERT INTO applications (org_id, user_id, year)
        VALUES (${ids.orgA}, ${ids.adminA}, 2027)`).rejects.toMatchObject({ code: "23505" });
    });
  });

  it("allows active-member promotion to upsert a legacy application through the partial index", async () => {
    await fixture(async (tx) => {
      const applicationId = randomUUID();
      await tx`INSERT INTO applications (id, org_id, user_id, year, status)
        VALUES (${applicationId}, ${ids.orgA}, ${ids.memberA}, 2027, 'draft')`;

      await tx`INSERT INTO applications (org_id, user_id, year, status)
        VALUES (${ids.orgA}, ${ids.memberA}, 2027, 'approved')
        ON CONFLICT (user_id, year) WHERE event_id IS NULL
        DO UPDATE SET status = EXCLUDED.status`;

      const rows = await tx`SELECT status FROM applications WHERE id = ${applicationId}`;
      expect(rows).toEqual([{ status: "approved" }]);
    });
  });

  it("allows only one application per profile and event", async () => {
    await fixture(async (tx) => {
      await tx`INSERT INTO applications (org_id, event_id, user_id, year)
        VALUES (${ids.orgA}, ${ids.main}, ${ids.memberA}, 2027)`;
      await expect(tx`INSERT INTO applications (org_id, event_id, user_id, year)
        VALUES (${ids.orgA}, ${ids.main}, ${ids.memberA}, 2027)`).rejects.toMatchObject({ code: "23505" });
    });
  });

  it("rejects document signatures attached to a different event", async () => {
    await fixture(async (tx) => {
      const applicationId = randomUUID();
      const regionalDocumentId = randomUUID();
      await tx`INSERT INTO applications (id, org_id, event_id, user_id, year)
        VALUES (${applicationId}, ${ids.orgA}, ${ids.main}, ${ids.memberA}, 2027)`;
      await tx`INSERT INTO documents (id, org_id, event_id, name, document_type, year)
        VALUES (${regionalDocumentId}, ${ids.orgA}, ${ids.regional}, 'Regional waiver', 'waiver', 2027)`;

      await expect(tx`INSERT INTO document_signatures (org_id, event_id, document_id, application_id)
        VALUES (${ids.orgA}, ${ids.main}, ${regionalDocumentId}, ${applicationId})`).rejects.toMatchObject({
        code: "23503",
      });
    });
  });

  it("rejects legacy null-event signatures that reference another organization's records", async () => {
    await fixture(async (tx) => {
      const applicationId = randomUUID();
      const documentId = randomUUID();
      await tx`INSERT INTO applications (id, org_id, user_id, year)
        VALUES (${applicationId}, ${ids.orgA}, ${ids.memberA}, 2027)`;
      await tx`INSERT INTO documents (id, org_id, name, document_type, year)
        VALUES (${documentId}, ${ids.orgA}, 'Legacy waiver', 'waiver', 2027)`;

      await expect(tx`INSERT INTO document_signatures (org_id, document_id, application_id)
        VALUES (${ids.orgB}, ${documentId}, ${applicationId})`).rejects.toMatchObject({ code: "23503" });
    });
  });

  it("rejects null-event submission receipts for another organization's application", async () => {
    await fixture(async (tx) => {
      const applicationId = randomUUID();
      await tx`INSERT INTO applications (id, org_id, user_id, year)
        VALUES (${applicationId}, ${ids.orgA}, ${ids.memberA}, 2027)`;

      await expect(tx`INSERT INTO public_application_submission_receipts (
        org_id, submission_key, application_id, accepted_year, payload_hash
      ) VALUES (${ids.orgB}, ${randomUUID()}, ${applicationId}, 2027, 'hash')`).rejects.toMatchObject({
        code: "23503",
      });
    });
  });

  it("allows a signature only when its application and document share the event", async () => {
    await fixture(async (tx) => {
      const applicationId = randomUUID();
      const documentId = randomUUID();
      await tx`INSERT INTO applications (id, org_id, event_id, user_id, year)
        VALUES (${applicationId}, ${ids.orgA}, ${ids.main}, ${ids.memberA}, 2027)`;
      await tx`INSERT INTO documents (id, org_id, event_id, name, document_type, year)
        VALUES (${documentId}, ${ids.orgA}, ${ids.main}, 'Main event waiver', 'waiver', 2027)`;
      await tx`INSERT INTO document_signatures (org_id, document_id, application_id)
        VALUES (${ids.orgA}, ${documentId}, ${applicationId})`;
      expect(await tx`SELECT id, event_id FROM document_signatures WHERE application_id = ${applicationId}`).toEqual([
        { id: expect.any(String), event_id: ids.main },
      ]);
    });
  });

  it("allows an event application to sign an organization-wide reusable document", async () => {
    await fixture(async (tx) => {
      const applicationId = randomUUID();
      const documentId = randomUUID();
      await tx`INSERT INTO applications (id, org_id, event_id, user_id, year)
        VALUES (${applicationId}, ${ids.orgA}, ${ids.main}, ${ids.memberA}, 2027)`;
      await tx`INSERT INTO documents (id, org_id, name, document_type, year)
        VALUES (${documentId}, ${ids.orgA}, 'Reusable waiver', 'waiver', 2027)`;

      await tx`INSERT INTO document_signatures (org_id, document_id, application_id)
        VALUES (${ids.orgA}, ${documentId}, ${applicationId})`;
      expect(await tx`SELECT event_id FROM document_signatures WHERE application_id = ${applicationId}`).toEqual([
        { event_id: ids.main },
      ]);
    });
  });

  it("allows the same profile to sign a reusable document for multiple event applications", async () => {
    await fixture(async (tx) => {
      const applicationA = randomUUID();
      const applicationB = randomUUID();
      const documentId = randomUUID();
      await tx`INSERT INTO applications (id, org_id, event_id, user_id, year) VALUES
        (${applicationA}, ${ids.orgA}, ${ids.main}, ${ids.memberA}, 2027),
        (${applicationB}, ${ids.orgA}, ${ids.regional}, ${ids.memberA}, 2027)`;
      await tx`INSERT INTO documents (id, org_id, name, document_type, year)
        VALUES (${documentId}, ${ids.orgA}, 'Reusable waiver', 'waiver', 2027)`;

      await tx`INSERT INTO document_signatures (org_id, document_id, application_id, user_id) VALUES
        (${ids.orgA}, ${documentId}, ${applicationA}, ${ids.memberA}),
        (${ids.orgA}, ${documentId}, ${applicationB}, ${ids.memberA})`;

      expect(
        await tx`SELECT event_id FROM document_signatures
        WHERE document_id = ${documentId} ORDER BY event_id`,
      ).toEqual(expect.arrayContaining([{ event_id: ids.main }, { event_id: ids.regional }]));
    });
  });

  it("allows a legacy application to sign an event-scoped document", async () => {
    await fixture(async (tx) => {
      const applicationId = randomUUID();
      const documentId = randomUUID();
      await tx`INSERT INTO applications (id, org_id, user_id, year)
        VALUES (${applicationId}, ${ids.orgA}, ${ids.memberA}, 2027)`;
      await tx`INSERT INTO documents (id, org_id, event_id, name, document_type, year)
        VALUES (${documentId}, ${ids.orgA}, ${ids.main}, 'Event waiver', 'waiver', 2027)`;

      await tx`INSERT INTO document_signatures (org_id, document_id, application_id)
        VALUES (${ids.orgA}, ${documentId}, ${applicationId})`;
      expect(await tx`SELECT event_id FROM document_signatures WHERE application_id = ${applicationId}`).toEqual([
        { event_id: ids.main },
      ]);
    });
  });

  it("rejects a null-event signature whose canonical parents belong to different events", async () => {
    await fixture(async (tx) => {
      const applicationId = randomUUID();
      const documentId = randomUUID();
      await tx`INSERT INTO applications (id, org_id, event_id, user_id, year)
        VALUES (${applicationId}, ${ids.orgA}, ${ids.main}, ${ids.memberA}, 2027)`;
      await tx`INSERT INTO documents (id, org_id, event_id, name, document_type, year)
        VALUES (${documentId}, ${ids.orgA}, ${ids.regional}, 'Regional waiver', 'waiver', 2027)`;

      await expect(tx`INSERT INTO document_signatures (org_id, document_id, application_id)
        VALUES (${ids.orgA}, ${documentId}, ${applicationId})`).rejects.toMatchObject({ code: "23503" });
    });
  });

  it("rejects parent updates that would split a legacy signature across events", async () => {
    await fixture(async (tx) => {
      const applicationId = randomUUID();
      const documentId = randomUUID();
      await tx`INSERT INTO applications (id, org_id, user_id, year)
        VALUES (${applicationId}, ${ids.orgA}, ${ids.memberA}, 2027)`;
      await tx`INSERT INTO documents (id, org_id, name, document_type, year)
        VALUES (${documentId}, ${ids.orgA}, 'Legacy waiver', 'waiver', 2027)`;
      await tx`INSERT INTO document_signatures (org_id, document_id, application_id)
        VALUES (${ids.orgA}, ${documentId}, ${applicationId})`;

      await tx`UPDATE applications SET event_id = ${ids.main} WHERE id = ${applicationId}`;
      expect(await tx`SELECT event_id FROM document_signatures WHERE application_id = ${applicationId}`).toEqual([
        { event_id: null },
      ]);
      await expect(tx`UPDATE documents SET event_id = ${ids.regional} WHERE id = ${documentId}`).rejects.toMatchObject({
        code: "23503",
      });
    });
  });

  async function signedApplication(tx: postgres.TransactionSql): Promise<string> {
    const applicationId = randomUUID();
    const documentId = randomUUID();
    await tx`INSERT INTO applications (id, org_id, event_id, user_id, year)
      VALUES (${applicationId}, ${ids.orgA}, ${ids.main}, ${ids.memberA}, 2027)`;
    await tx`INSERT INTO documents (id, org_id, event_id, name, document_type, year)
      VALUES (${documentId}, ${ids.orgA}, ${ids.main}, 'Event waiver', 'waiver', 2027)`;
    await tx`INSERT INTO document_signatures (org_id, document_id, application_id)
      VALUES (${ids.orgA}, ${documentId}, ${applicationId})`;
    return applicationId;
  }

  it("enforces signature event consistency on privileged application updates", async () => {
    await fixture(async (tx) => {
      const applicationId = await signedApplication(tx);

      await expect(
        tx`UPDATE applications SET event_id = ${ids.regional} WHERE id = ${applicationId}`,
      ).rejects.toMatchObject({
        code: "23503",
      });
    });
  });

  it("denies authenticated admins direct application updates (SUPA-01)", async () => {
    await fixture(async (tx) => {
      const applicationId = await signedApplication(tx);
      await session(tx, ids.adminA, ids.orgA);

      await expect(
        tx`UPDATE applications SET event_id = ${ids.regional} WHERE id = ${applicationId}`,
      ).rejects.toMatchObject({
        code: "42501",
      });
    });
  });

  it("serializes signature inserts with concurrent parent event updates", async () => {
    await withCommittedSignatureParents(async (parents) => {
      if (!client) throw new Error("Missing isolated runtime database");
      let releaseParentUpdate: () => void = () => undefined;
      let markParentUpdated: () => void = () => undefined;
      let markInsertStarted: () => void = () => undefined;
      const waitToCommitParent = new Promise<void>((resolve) => {
        releaseParentUpdate = resolve;
      });
      const parentUpdated = new Promise<void>((resolve) => {
        markParentUpdated = resolve;
      });
      const insertStarted = new Promise<void>((resolve) => {
        markInsertStarted = resolve;
      });

      const updatePromise = client.begin(async (tx) => {
        await tx`UPDATE documents SET event_id = ${parents.eventB} WHERE id = ${parents.documentId}`;
        markParentUpdated();
        await waitToCommitParent;
      });

      let insertPromise: Promise<unknown> | undefined;
      try {
        await parentUpdated;
        insertPromise = client.begin(async (tx) => {
          markInsertStarted();
          await tx`INSERT INTO document_signatures (org_id, document_id, application_id)
            VALUES (${parents.orgId}, ${parents.documentId}, ${parents.applicationId})`;
        });
        await insertStarted;

        const insertState = await Promise.race([
          insertPromise.then(
            () => "completed" as const,
            () => "rejected" as const,
          ),
          delay(50).then(() => "blocked" as const),
        ]);
        expect(insertState).toBe("blocked");

        releaseParentUpdate();
        await updatePromise;
        await expect(insertPromise).rejects.toMatchObject({ code: "23503" });
      } finally {
        releaseParentUpdate();
        await Promise.allSettled([updatePromise, ...(insertPromise ? [insertPromise] : [])]);
      }
    });
  });

  it("serializes conflicting parent updates under repeatable read", async () => {
    await withCommittedSignatureParents(
      async (parents) => {
        if (!client) throw new Error("Missing isolated runtime database");
        await client`INSERT INTO document_signatures (org_id, document_id, application_id)
          VALUES (${parents.orgId}, ${parents.documentId}, ${parents.applicationId})`;

        let releaseApplicationUpdate: () => void = () => undefined;
        let markApplicationUpdated: () => void = () => undefined;
        let markDocumentSnapshot: () => void = () => undefined;
        const waitToCommitApplication = new Promise<void>((resolve) => {
          releaseApplicationUpdate = resolve;
        });
        const applicationUpdated = new Promise<void>((resolve) => {
          markApplicationUpdated = resolve;
        });
        const documentSnapshotTaken = new Promise<void>((resolve) => {
          markDocumentSnapshot = resolve;
        });

        const applicationUpdate = client.begin(async (tx) => {
          await tx`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ`;
          await tx`SELECT id FROM applications WHERE id = ${parents.applicationId}`;
          await tx`UPDATE applications SET event_id = ${parents.eventA} WHERE id = ${parents.applicationId}`;
          markApplicationUpdated();
          await waitToCommitApplication;
        });

        let documentUpdate: Promise<unknown> | undefined;
        try {
          await applicationUpdated;
          documentUpdate = client.begin(async (tx) => {
            await tx`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ`;
            await tx`SELECT id FROM documents WHERE id = ${parents.documentId}`;
            markDocumentSnapshot();
            await tx`UPDATE documents SET event_id = ${parents.eventB} WHERE id = ${parents.documentId}`;
          });
          await documentSnapshotTaken;

          const updateState = await Promise.race([
            documentUpdate.then(
              () => "completed" as const,
              () => "rejected" as const,
            ),
            delay(50).then(() => "blocked" as const),
          ]);
          expect(updateState).toBe("blocked");

          releaseApplicationUpdate();
          await applicationUpdate;
          await expect(documentUpdate).rejects.toMatchObject({ code: "40001" });
        } finally {
          releaseApplicationUpdate();
          await Promise.allSettled([applicationUpdate, ...(documentUpdate ? [documentUpdate] : [])]);
        }
      },
      () => null,
    );
  });

  it("rejects application children that cross organization boundaries", async () => {
    await fixture(async (tx) => {
      const applicationId = randomUUID();
      await tx`INSERT INTO applications (id, org_id, event_id, user_id, year)
        VALUES (${applicationId}, ${ids.orgA}, ${ids.main}, ${ids.memberA}, 2027)`;
      await expect(tx`INSERT INTO application_audit_logs (org_id, application_id, action)
        VALUES (${ids.orgB}, ${applicationId}, 'approved')`).rejects.toMatchObject({ code: "23503" });
    });
  });

  it("rejects interview bookings attached to an application from another organization", async () => {
    await fixture(async (tx) => {
      const applicationId = randomUUID();
      const bookingLinkId = randomUUID();
      const interviewerId = randomUUID();
      await tx`INSERT INTO applications (id, org_id, event_id, user_id, year)
        VALUES (${applicationId}, ${ids.orgA}, ${ids.main}, ${ids.memberA}, 2027)`;
      await tx`INSERT INTO booking_links (id, org_id, slug)
        VALUES (${bookingLinkId}, ${ids.orgB}, ${`cross-org-${bookingLinkId}`})`;
      await tx`INSERT INTO interviewers (id, org_id, user_id)
        VALUES (${interviewerId}, ${ids.orgB}, ${ids.adminB})`;

      await expect(tx`INSERT INTO interview_bookings (
        org_id, application_id, booking_link_id, interviewer_id, candidate_name,
        candidate_email, candidate_timezone, starts_at, ends_at
      ) VALUES (
        ${ids.orgB}, ${applicationId}, ${bookingLinkId}, ${interviewerId}, 'Applicant',
        'applicant@example.invalid', 'UTC', '2027-01-01T10:00:00Z', '2027-01-01T10:30:00Z'
      )`).rejects.toMatchObject({ code: "23503" });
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

  it("allows same-year event logistics to coexist without inventing legacy years", async () => {
    await fixture(async (tx) => {
      const mainShelterId = randomUUID();
      const regionalShelterId = randomUUID();
      const overlapId = randomUUID();
      await tx`INSERT INTO events (id, org_id, slug, name, status, start_date, end_date, timezone)
        VALUES (${overlapId}, ${ids.orgA}, 'overlap', 'Overlapping regional event', 'published',
          '2027-12-29', '2028-01-01', 'UTC')`;
      await tx`INSERT INTO event_participations (org_id, event_id, profile_id, status) VALUES
        (${ids.orgA}, ${ids.main}, ${ids.memberA}, 'confirmed'),
        (${ids.orgA}, ${ids.regional}, ${ids.memberA}, 'confirmed'),
        (${ids.orgA}, ${ids.third}, ${ids.memberA}, 'confirmed'),
        (${ids.orgA}, ${overlapId}, ${ids.memberA}, 'confirmed')`;

      await tx`INSERT INTO shelters (id, org_id, event_id, shelter_type, owner_user_id)
        VALUES
          (${mainShelterId}, ${ids.orgA}, ${ids.main}, 'tent', ${ids.memberA}),
          (${regionalShelterId}, ${ids.orgA}, ${ids.regional}, 'tent', ${ids.memberA})`;
      await tx`INSERT INTO shelter_assignments (org_id, event_id, shelter_id, user_id)
        VALUES
          (${ids.orgA}, ${ids.main}, ${mainShelterId}, ${ids.memberA}),
          (${ids.orgA}, ${ids.regional}, ${regionalShelterId}, ${ids.memberA})`;
      await tx`INSERT INTO shelter_payer_requests (org_id, event_id, requester_id, payer_id)
        VALUES
          (${ids.orgA}, ${ids.main}, ${ids.memberA}, ${ids.adminA}),
          (${ids.orgA}, ${ids.regional}, ${ids.memberA}, ${ids.adminA})`;

      await tx`INSERT INTO sap_allocations (org_id, event_id, total_allocated)
        VALUES (${ids.orgA}, ${ids.main}, 2), (${ids.orgA}, ${ids.regional}, 3)`;
      await tx`INSERT INTO sap_assignments (org_id, event_id, user_id)
        VALUES (${ids.orgA}, ${ids.main}, ${ids.memberA}), (${ids.orgA}, ${ids.regional}, ${ids.memberA})`;
      await tx`INSERT INTO sap_day_allocations (org_id, event_id, access_date, slots_available)
        VALUES
          (${ids.orgA}, ${ids.main}, '2027-12-31', 2),
          (${ids.orgA}, ${ids.regional}, '2027-12-31', 3)`;
      await tx`INSERT INTO shopping_items (org_id, event_id, title)
        VALUES
          (${ids.orgA}, ${ids.main}, 'Water'),
          (${ids.orgA}, ${ids.regional}, 'Water')`;

      expect(
        await tx`SELECT event_id, year FROM sap_allocations WHERE org_id = ${ids.orgA} ORDER BY event_id`,
      ).toHaveLength(2);
      expect(await tx`SELECT event_id, year FROM sap_assignments WHERE org_id = ${ids.orgA}`).toHaveLength(2);
      expect(await tx`SELECT event_id, year FROM shopping_items WHERE org_id = ${ids.orgA}`).toHaveLength(2);
    });
  });

  it("keeps legacy annual uniqueness while applying new event uniqueness per organization", async () => {
    await fixture(async (tx) => {
      await tx`INSERT INTO sap_allocations (org_id, year, total_allocated)
        VALUES (${ids.orgA}, 2027, 10), (${ids.orgB}, 2027, 20)`;
      await expect(tx`INSERT INTO sap_allocations (org_id, year, total_allocated)
        VALUES (${ids.orgA}, 2027, 30)`).rejects.toMatchObject({ code: "23505" });
    });
  });

  it("allocates one payment across same-year event dues without changing provider identity", async () => {
    await fixture(async (tx) => {
      const mainTierId = randomUUID();
      const regionalTierId = randomUUID();
      const paymentId = randomUUID();
      const donationPaymentId = randomUUID();
      const yearlessPaymentId = randomUUID();
      const givebutterTransactionId = `event-finance-${paymentId}`;
      const codeId = randomUUID();

      await tx`INSERT INTO event_participations (org_id, event_id, profile_id, status) VALUES
        (${ids.orgA}, ${ids.main}, ${ids.memberA}, 'confirmed'),
        (${ids.orgA}, ${ids.regional}, ${ids.memberA}, 'confirmed'),
        (${ids.orgA}, ${ids.third}, ${ids.memberA}, 'confirmed')`;
      await tx`INSERT INTO fee_tiers (id, org_id, event_id, year, name, display_name, amount) VALUES
        (${mainTierId}, ${ids.orgA}, ${ids.main}, 2027, 'base_dues', 'Main dues', 40),
        (${regionalTierId}, ${ids.orgA}, ${ids.regional}, 2027, 'base_dues', 'Regional dues', 60)`;
      await tx`INSERT INTO fee_assignments (org_id, event_id, user_id, fee_tier_id, fee_type) VALUES
        (${ids.orgA}, ${ids.main}, ${ids.memberA}, ${mainTierId}, 'base'),
        (${ids.orgA}, ${ids.regional}, ${ids.memberA}, ${regionalTierId}, 'base')`;
      await expect(
        tx.savepoint(
          (sp) => sp`INSERT INTO fee_assignments (org_id, event_id, user_id, fee_tier_id, fee_type)
            VALUES (${ids.orgA}, ${ids.main}, ${ids.memberA}, ${mainTierId}, 'base')`,
        ),
      ).rejects.toMatchObject({ code: "23505" });
      await tx`INSERT INTO pricing_windows (org_id, event_id, fee_tier_id, name, starts_at, ends_at, base_amount)
        VALUES
          (${ids.orgA}, ${ids.main}, ${mainTierId}, 'Early rate', '2027-01-01T00:00:00Z', '2027-02-01T00:00:00Z', 35),
          (${ids.orgA}, ${ids.regional}, ${regionalTierId}, 'Early rate', '2027-01-01T00:00:00Z', '2027-02-01T00:00:00Z', 50)`;
      await expect(
        tx.savepoint(
          (sp) => sp`INSERT INTO pricing_windows (org_id, event_id, fee_tier_id, name, starts_at, ends_at, base_amount)
            VALUES (${ids.orgA}, ${ids.main}, ${regionalTierId}, 'Wrong event rate', '2027-01-01T00:00:00Z', '2027-02-01T00:00:00Z', 50)`,
        ),
      ).rejects.toMatchObject({ code: "23503" });
      await tx`INSERT INTO payments (id, org_id, amount, givebutter_transaction_id, payment_status)
        VALUES (${paymentId}, ${ids.orgA}, 100, ${givebutterTransactionId}, 'succeeded')`;
      await tx`INSERT INTO dues_payments (payment_id, org_id, event_id, user_id, fee_tier_id, description, price, total, dues_type, year)
        VALUES
          (${paymentId}, ${ids.orgA}, ${ids.main}, ${ids.memberA}, ${mainTierId}, 'Main event dues', 40, 40, 'base_dues', 2027),
          (${paymentId}, ${ids.orgA}, ${ids.regional}, ${ids.memberA}, ${regionalTierId}, 'Regional event dues', 60, 60, 'base_dues', 2027)`;
      await tx`INSERT INTO payments (id, org_id, amount, payment_status)
        VALUES (${donationPaymentId}, ${ids.orgA}, 21, 'succeeded')`;
      await tx`INSERT INTO dues_payments (payment_id, org_id, event_id, user_id, description, price, total, dues_type, year)
        VALUES
          (${donationPaymentId}, ${ids.orgA}, ${ids.main}, ${ids.memberA}, 'Main event donation', 7, 7, 'donation', 2027),
          (${donationPaymentId}, ${ids.orgA}, ${ids.regional}, ${ids.memberA}, 'Regional event donation', 11, 11, 'donation', 2027),
          (${donationPaymentId}, ${ids.orgA}, ${ids.main}, ${ids.memberA}, 'Yearless event donation', 3, 3, 'donation', NULL)`;
      await tx`INSERT INTO payments (id, org_id, amount, payment_status)
        VALUES (${yearlessPaymentId}, ${ids.orgA}, 7, 'succeeded')`;
      await tx`INSERT INTO dues_payments (payment_id, org_id, event_id, user_id, description, price, total, dues_type)
        VALUES (${yearlessPaymentId}, ${ids.orgA}, ${ids.main}, ${ids.memberA}, 'Main event yearless dues', 7, 7, 'base_dues')`;
      await tx`INSERT INTO shelters (org_id, event_id, owner_user_id, shelter_type, rv_amperage)
        VALUES (${ids.orgA}, ${ids.main}, ${ids.memberA}, 'rv', 30)`;

      const duesReport = await tx`SELECT event_id, dues_type, total_collected::numeric AS total_collected
        FROM event_dues_summary WHERE org_id = ${ids.orgA} AND event_id IN (${ids.main}, ${ids.regional})
        ORDER BY event_id, dues_type`;
      const totalsByEvent = Object.fromEntries(
        [ids.main, ids.regional].map((eventId) => [
          eventId,
          duesReport
            .filter((row) => row.event_id === eventId)
            .map((row) => `${row.dues_type}:${Number(row.total_collected)}`)
            .sort()
            .join(","),
        ]),
      );
      expect(totalsByEvent).toEqual({
        [ids.main]: "base_dues:47,donation:10",
        [ids.regional]: "base_dues:60,donation:11",
      });

      const browserGrants = await tx`SELECT
        has_table_privilege('anon', 'public.event_dues_summary', 'SELECT') AS anon_select,
        has_table_privilege('authenticated', 'public.event_dues_summary', 'SELECT') AS authenticated_select,
        has_table_privilege('rls_client', 'public.event_dues_summary', 'SELECT') AS rls_client_select,
        has_table_privilege('anon', 'public.event_member_dues_status', 'SELECT') AS member_anon_select,
        has_table_privilege('authenticated', 'public.event_member_dues_status', 'SELECT') AS member_authenticated_select`;
      expect(browserGrants).toEqual([
        {
          anon_select: false,
          authenticated_select: false,
          rls_client_select: false,
          member_anon_select: false,
          member_authenticated_select: false,
        },
      ]);

      const eventMemberStatus = await tx`SELECT event_id, has_paid_base_dues, total_paid::float8 AS total_paid,
          total_donations::float8 AS total_donations, owns_rv_shelter, rv_amperage
        FROM public.event_member_dues_status
        WHERE org_id = ${ids.orgA} AND user_id = ${ids.memberA}
          AND event_id IN (${ids.main}, ${ids.regional})
        ORDER BY event_id`;
      expect(eventMemberStatus).toEqual(
        [
          {
            event_id: ids.main,
            has_paid_base_dues: true,
            total_paid: 47,
            total_donations: 10,
            owns_rv_shelter: true,
            rv_amperage: 30,
          },
          {
            event_id: ids.regional,
            has_paid_base_dues: true,
            total_paid: 60,
            total_donations: 11,
            owns_rv_shelter: false,
            rv_amperage: null,
          },
        ].sort((left, right) => left.event_id.localeCompare(right.event_id)),
      );

      // Every line above belongs to an event, so the annual views count none of them
      // (playa-0i3qp.11.103): the two events' base_dues tiers of 2027 no longer each sum both
      // events' lines, and nothing event-owned reads as an annual payment.
      const annualStatus = await tx`SELECT total_paid::float8 AS total_paid, total_donations::float8 AS total_donations,
          has_paid_base_dues
        FROM public.member_dues_status WHERE org_id = ${ids.orgA} AND user_id = ${ids.memberA}`;
      expect(annualStatus).toEqual([{ total_paid: 0, total_donations: 0, has_paid_base_dues: false }]);

      const annualSummary = await tx`SELECT dues_type FROM dues_summary WHERE org_id = ${ids.orgA} AND year = 2027`;
      expect(annualSummary).toEqual([]);

      await tx`INSERT INTO discount_codes (id, org_id, code, discount_type, discount_value)
        VALUES (${codeId}, ${ids.orgA}, 'SHARED10', 'percent', 10)`;
      await tx`INSERT INTO discount_code_events (org_id, discount_code_id, event_id) VALUES
        (${ids.orgA}, ${codeId}, ${ids.main}),
        (${ids.orgA}, ${codeId}, ${ids.regional})`;
      await tx`INSERT INTO discounts_applied (org_id, event_id, user_id, discount_code_id) VALUES
        (${ids.orgA}, ${ids.main}, ${ids.memberA}, ${codeId}),
        (${ids.orgA}, ${ids.regional}, ${ids.memberA}, ${codeId})`;
      await tx`INSERT INTO scholarships (org_id, event_id, user_id, promo_code, discount_amount, discount_code_id) VALUES
        (${ids.orgA}, ${ids.main}, ${ids.memberA}, 'MAIN-SCHOLARSHIP', 15, ${codeId}),
        (${ids.orgA}, ${ids.regional}, ${ids.memberA}, 'REGIONAL-SCHOLARSHIP', 20, ${codeId})`;
      await tx`INSERT INTO dues_collections (org_id, event_id, title, status) VALUES
        (${ids.orgA}, ${ids.main}, 'Main event collection', 'active'),
        (${ids.orgA}, ${ids.regional}, 'Regional event collection', 'active')`;
      await tx`INSERT INTO givebutter_widgets (org_id, event_id, category, tier_key, widget_id) VALUES
        (${ids.orgA}, ${ids.main}, 'dues', 'base', 'MAINWIDGET'),
        (${ids.orgA}, ${ids.regional}, 'dues', 'base', 'REGIONALWIDGET')`;
      await expect(
        tx.savepoint(
          (sp) => sp`INSERT INTO givebutter_widgets (org_id, event_id, category, tier_key, widget_id)
            VALUES (${ids.orgA}, ${ids.main}, 'dues', 'base', 'DUPLICATEWIDGET')`,
        ),
      ).rejects.toMatchObject({ code: "23505" });

      const eventYears = await tx`SELECT DISTINCT year FROM dues_payments WHERE payment_id = ${paymentId}`;
      expect(eventYears).toEqual([{ year: 2027 }]);
      const widgetYears =
        await tx`SELECT DISTINCT year FROM givebutter_widgets WHERE org_id = ${ids.orgA} AND event_id IS NOT NULL`;
      expect(widgetYears).toEqual([{ year: null }]);
      const allocations = await tx`SELECT event_id, sum(total)::numeric AS allocated
        FROM dues_payments WHERE payment_id = ${paymentId} GROUP BY event_id ORDER BY event_id`;
      expect(
        Object.fromEntries(allocations.map((allocation) => [allocation.event_id, Number(allocation.allocated)])),
      ).toEqual({
        [ids.main]: 40,
        [ids.regional]: 60,
      });
      const [storedPayment] = await tx`SELECT amount::numeric AS amount, givebutter_transaction_id
        FROM payments WHERE id = ${paymentId}`;
      expect(Number(storedPayment.amount)).toBe(100);
      expect(storedPayment.givebutter_transaction_id).toBe(givebutterTransactionId);

      const legacyPaymentId = randomUUID();
      await tx`INSERT INTO payments (id, org_id, amount, payment_status)
        VALUES (${legacyPaymentId}, ${ids.orgA}, 12, 'succeeded')`;
      await tx`INSERT INTO dues_payments (payment_id, org_id, user_id, description, price, total, year)
        VALUES (${legacyPaymentId}, ${ids.orgA}, ${ids.memberA}, 'Legacy annual dues', 12, 12, 2027)`;
      const [legacyLine] = await tx`SELECT event_id, year FROM dues_payments WHERE payment_id = ${legacyPaymentId}`;
      expect(legacyLine).toEqual({ event_id: null, year: 2027 });

      await expect(
        tx.savepoint(
          (sp) => sp`INSERT INTO discounts_applied (org_id, event_id, user_id, discount_code_id)
            VALUES (${ids.orgA}, ${ids.third}, ${ids.memberA}, ${codeId})`,
        ),
      ).rejects.toMatchObject({ code: "23503" });
    });
  });

  it("reports event shift coverage independently and excludes canceled and waitlisted signups", async () => {
    await fixture(async (tx) => {
      await tx`INSERT INTO event_participations (org_id, event_id, profile_id, status) VALUES
        (${ids.orgA}, ${ids.main}, ${ids.memberA}, 'confirmed'),
        (${ids.orgA}, ${ids.main}, ${ids.adminA}, 'confirmed'),
        (${ids.orgA}, ${ids.regional}, ${ids.adminA}, 'confirmed')`;
      const { mainShiftId, regionalShiftId } = await seedShiftRows(tx);
      await tx`INSERT INTO shift_signups (org_id, event_id, shift_id, user_id, status)
        VALUES (${ids.orgA}, ${ids.main}, ${mainShiftId}, ${ids.memberA}, 'signed_up')`;
      await tx`INSERT INTO shift_signups (org_id, event_id, shift_id, user_id, status, waitlisted_at)
        VALUES (${ids.orgA}, ${ids.main}, ${mainShiftId}, ${ids.adminA}, 'signed_up', now())`;
      await tx`INSERT INTO shift_signups (org_id, event_id, shift_id, user_id, status, canceled_at)
        VALUES (${ids.orgA}, ${ids.regional}, ${regionalShiftId}, ${ids.adminA}, 'signed_up', now())`;
      const result = await tx`SELECT event_id, scheduled_shifts::int, published_shifts::int, filled_slots::int,
        capacity_slots::int, open_slots::int, unlimited_shifts::int, waitlisted_signups::int
        FROM event_shift_coverage_summary WHERE org_id = ${ids.orgA}
        AND event_id IN (${ids.main}, ${ids.regional}, ${ids.third}) ORDER BY event_id`;

      expect(result).toHaveLength(3);
      expect(result.find((row) => row.event_id === ids.main)).toMatchObject({
        scheduled_shifts: 1,
        published_shifts: 1,
        filled_slots: 1,
        capacity_slots: 6,
        open_slots: 5,
        unlimited_shifts: 0,
        waitlisted_signups: 1,
      });
      expect(result.find((row) => row.event_id === ids.regional)).toMatchObject({
        scheduled_shifts: 1,
        filled_slots: 0,
        capacity_slots: 6,
        open_slots: 6,
        waitlisted_signups: 0,
      });
      expect(result.find((row) => row.event_id === ids.third)).toMatchObject({
        scheduled_shifts: 0,
        filled_slots: 0,
        capacity_slots: 0,
        open_slots: 0,
      });

      const browserGrants = await tx`SELECT
        has_table_privilege('anon', 'public.event_shift_coverage_summary', 'SELECT') AS anon_select,
        has_table_privilege('authenticated', 'public.event_shift_coverage_summary', 'SELECT') AS authenticated_select,
        has_table_privilege('rls_client', 'public.event_shift_coverage_summary', 'SELECT') AS rls_client_select`;
      // Readers are dbAdmin only; browser sessions lost the grant (playa-0i3qp.11.114 per-view pass).
      expect(browserGrants).toEqual([{ anon_select: false, authenticated_select: false, rls_client_select: false }]);

      await session(tx, ids.adminA);
      await expect(
        tx.savepoint((sp) => sp`SELECT 1 FROM event_shift_coverage_summary WHERE org_id = ${ids.orgA}`),
      ).rejects.toMatchObject({ code: "42501" });
    });
  });

  it("keeps event shift details separate from annual compatibility views", async () => {
    await fixture(async (tx) => {
      await tx`INSERT INTO event_participations (org_id, event_id, profile_id, status, attendance_response) VALUES
        (${ids.orgA}, ${ids.main}, ${ids.memberA}, 'confirmed', 'attending'),
        (${ids.orgA}, ${ids.main}, ${ids.adminA}, 'confirmed', 'attending'),
        (${ids.orgA}, ${ids.regional}, ${ids.adminA}, 'confirmed', 'attending')`;
      const { mainShiftId, regionalShiftId } = await seedShiftRows(tx);
      const legacyShiftId = randomUUID();
      const [shiftType] = await tx`SELECT shift_type_id FROM shifts WHERE id = ${mainShiftId}`;
      await tx`INSERT INTO shifts (id, org_id, shift_type_id, shift_date, year)
        VALUES (${legacyShiftId}, ${ids.orgA}, ${shiftType.shift_type_id}, '2027-05-01', 2027)`;
      await withLegacyAnnualSeed(
        tx,
        (s) => s`INSERT INTO member_camp_years
        (user_id, org_id, year, arrival_date, departure_date, attendance_response)
        VALUES (${ids.memberA}, ${ids.orgA}, 2027, '2027-01-01', '2027-12-31', 'attending')`,
      );
      await tx`INSERT INTO shift_signups (org_id, event_id, shift_id, user_id, status)
        VALUES (${ids.orgA}, ${ids.main}, ${mainShiftId}, ${ids.memberA}, 'signed_up')`;
      await tx`INSERT INTO shift_signups (org_id, event_id, shift_id, user_id, status, waitlisted_at)
        VALUES (${ids.orgA}, ${ids.main}, ${mainShiftId}, ${ids.adminA}, 'signed_up', now())`;

      const eventRows = await tx`SELECT event_id, id, current_signups::int, available_slots::int
        FROM event_shift_details WHERE org_id = ${ids.orgA} ORDER BY event_id`;
      const eventRowsById = Object.fromEntries(eventRows.map((row) => [row.event_id, row]));
      expect(eventRowsById).toEqual({
        [ids.main]: { event_id: ids.main, id: mainShiftId, current_signups: 1, available_slots: 5 },
        [ids.regional]: { event_id: ids.regional, id: regionalShiftId, current_signups: 0, available_slots: 6 },
      });

      expect(
        await tx`SELECT id FROM shift_details WHERE id IN (${mainShiftId}, ${regionalShiftId}, ${legacyShiftId})`,
      ).toEqual([{ id: legacyShiftId }]);
      expect(
        await tx`SELECT shift_id FROM shift_eligibility_pool
        WHERE shift_id IN (${mainShiftId}, ${regionalShiftId}, ${legacyShiftId})`,
      ).toEqual([{ shift_id: legacyShiftId }]);
      expect(
        await tx`SELECT shift_id FROM user_shift_eligibility
        WHERE shift_id IN (${mainShiftId}, ${regionalShiftId}, ${legacyShiftId})`,
      ).toEqual([{ shift_id: legacyShiftId }]);
      expect(await tx`SELECT user_id, shift_count::int FROM shift_gap_members WHERE user_id = ${ids.memberA}`).toEqual([
        { user_id: ids.memberA, shift_count: 0 },
      ]);

      const invokerViews = await tx`
        SELECT count(*)::int AS count
        FROM pg_class
        WHERE relnamespace = 'public'::regnamespace
          AND relname = ANY(ARRAY['shift_eligibility_pool', 'shift_gap_members'])
          AND 'security_invoker=true' = ANY(reloptions)`;
      expect(invokerViews).toEqual([{ count: 2 }]);

      const browserGrants = await tx`SELECT
        has_table_privilege('anon', 'public.event_shift_details', 'SELECT') AS anon_select,
        has_table_privilege('authenticated', 'public.event_shift_details', 'SELECT') AS authenticated_select,
        has_table_privilege('rls_client', 'public.event_shift_details', 'SELECT') AS rls_client_select`;
      expect(browserGrants).toEqual([{ anon_select: false, authenticated_select: false, rls_client_select: false }]);
    });
  });

  it("keeps event shift eligibility and staffing gaps keyed to each participation", async () => {
    await fixture(async (tx) => {
      await tx`INSERT INTO event_participations
        (org_id, event_id, profile_id, status, attendance_response, arrival_date, departure_date)
        VALUES (${ids.orgA}, ${ids.main}, ${ids.memberA}, 'confirmed', 'attending', '2027-12-31', '2028-01-01')`;
      const [mainAdmin] = await tx`INSERT INTO event_participations
        (org_id, event_id, profile_id, status, attendance_response, arrival_date, departure_date)
        VALUES (${ids.orgA}, ${ids.main}, ${ids.adminA}, 'confirmed', 'attending', '2027-12-28', '2027-12-30')
        RETURNING id`;
      await tx`INSERT INTO event_participations
        (org_id, event_id, profile_id, status, attendance_response, arrival_date, departure_date)
        VALUES
          (${ids.orgA}, ${ids.regional}, ${ids.memberA}, 'confirmed', 'attending', '2027-03-02', '2027-03-03'),
          (${ids.orgA}, ${ids.regional}, ${ids.adminA}, 'confirmed', 'attending', '2027-03-01', '2027-03-02'),
          (${ids.orgA}, ${ids.third}, ${ids.memberA}, 'pending', 'attending', '2027-06-01', '2027-06-01'),
          (${ids.orgB}, ${ids.foreign}, ${ids.adminB}, 'confirmed', 'attending', '2027-12-31', '2028-01-01')`;
      await tx`UPDATE profiles SET status = 'inactive' WHERE id = ${ids.memberA}`;
      await tx`UPDATE profiles SET role = 'super_admin' WHERE id = ${ids.adminA}`;

      const { mainShiftId, regionalShiftId } = await seedShiftRows(tx);
      const [mainShiftType] = await tx`SELECT shift_type_id FROM shifts WHERE id = ${mainShiftId}`;
      const setupShiftId = randomUUID();
      const legacySignupShiftId = randomUUID();
      await tx`INSERT INTO shifts (id, org_id, event_id, shift_type_id, shift_date, year)
        VALUES (${setupShiftId}, ${ids.orgA}, ${ids.main}, ${mainShiftType.shift_type_id}, '2027-12-29', 2027)`;
      await tx`INSERT INTO shifts (id, org_id, event_id, shift_type_id, shift_date, year)
        VALUES (${legacySignupShiftId}, ${ids.orgA}, ${ids.regional}, ${mainShiftType.shift_type_id}, '2027-03-02', 2027)`;
      await tx`INSERT INTO camp_participation_details (org_id, event_id, participation_id, is_build_crew)
        VALUES (${ids.orgA}, ${ids.main}, ${mainAdmin.id}, true)`;
      await tx`INSERT INTO shift_signups (org_id, event_id, shift_id, user_id, status)
        VALUES (${ids.orgA}, ${ids.main}, ${mainShiftId}, ${ids.memberA}, 'signed_up')`;
      await tx`INSERT INTO shift_signups (org_id, event_id, shift_id, user_id, status, waitlisted_at)
        VALUES (${ids.orgA}, ${ids.main}, ${mainShiftId}, ${ids.adminA}, 'signed_up', now())`;
      await tx`INSERT INTO shift_signups (org_id, event_id, shift_id, user_id, status, canceled_at)
        VALUES (${ids.orgA}, ${ids.regional}, ${regionalShiftId}, ${ids.memberA}, 'signed_up', now())`;
      await tx`SET LOCAL session_replication_role = replica`;
      await tx`INSERT INTO shift_signups (org_id, event_id, shift_id, user_id, status)
        VALUES (${ids.orgA}, NULL, ${legacySignupShiftId}, ${ids.adminA}, 'signed_up')`;
      await tx`SET LOCAL session_replication_role = origin`;

      const eligibility = await tx`SELECT event_id, shift_id, profile_id, is_eligible
        FROM event_shift_eligibility_pool WHERE org_id = ${ids.orgA}
        AND event_id IN (${ids.main}, ${ids.regional})`;
      expect(eligibility).toHaveLength(8);
      expect(eligibility).toContainEqual({
        event_id: ids.main,
        shift_id: mainShiftId,
        profile_id: ids.memberA,
        is_eligible: true,
      });
      expect(eligibility).toContainEqual({
        event_id: ids.regional,
        shift_id: regionalShiftId,
        profile_id: ids.memberA,
        is_eligible: false,
      });

      const userEligibility = await tx`SELECT event_id, shift_id, user_id, is_eligible, is_build_week_shift
        FROM event_user_shift_eligibility WHERE org_id = ${ids.orgA}
        AND event_id IN (${ids.main}, ${ids.regional})`;
      expect(userEligibility).toHaveLength(8);
      expect(userEligibility).toContainEqual({
        event_id: ids.main,
        shift_id: setupShiftId,
        user_id: ids.adminA,
        is_eligible: true,
        is_build_week_shift: true,
      });
      expect(userEligibility).toContainEqual({
        event_id: ids.regional,
        shift_id: regionalShiftId,
        user_id: ids.memberA,
        is_eligible: false,
        is_build_week_shift: false,
      });

      const gapMembers = await tx`SELECT event_id, user_id, shift_count::int, days_attending
        FROM event_shift_gap_members WHERE org_id = ${ids.orgA}
        AND event_id IN (${ids.main}, ${ids.regional}) ORDER BY event_id, user_id`;
      expect(gapMembers).toHaveLength(2);
      expect(gapMembers).toContainEqual({ event_id: ids.main, user_id: ids.adminA, shift_count: 0, days_attending: 3 });
      expect(gapMembers).toContainEqual({
        event_id: ids.regional,
        user_id: ids.memberA,
        shift_count: 0,
        days_attending: 2,
      });
      expect(await tx`SELECT event_id FROM shift_signups WHERE shift_id = ${legacySignupShiftId}`).toEqual([
        { event_id: null },
      ]);
      const regionalShiftReports = await tx`
        SELECT d.current_signups::int, c.filled_slots::int, c.open_slots::int
        FROM event_shift_details d
        JOIN event_shift_coverage_summary c ON c.org_id = d.org_id AND c.event_id = d.event_id
        WHERE d.org_id = ${ids.orgA} AND d.event_id = ${ids.regional} AND d.id = ${legacySignupShiftId}`;
      expect(regionalShiftReports).toEqual([{ current_signups: 1, filled_slots: 1, open_slots: 11 }]);

      const grants = await tx`SELECT
        has_table_privilege('anon', 'public.event_shift_eligibility_pool', 'SELECT') AS anon_pool,
        has_table_privilege('authenticated', 'public.event_user_shift_eligibility', 'SELECT') AS authenticated_user,
        has_table_privilege('rls_client', 'public.event_shift_gap_members', 'SELECT') AS rls_gap,
        has_table_privilege('service_role', 'public.event_shift_eligibility_pool', 'SELECT') AS service_pool`;
      expect(grants).toEqual([{ anon_pool: false, authenticated_user: false, rls_gap: false, service_pool: true }]);
    });
  });

  it("scopes event budgets and vendor obligations to their event and organization", async () => {
    await fixture(async (tx) => {
      const vendorId = randomUUID();
      const foreignVendorId = randomUUID();
      await tx`INSERT INTO vendors (id, org_id, name) VALUES
        (${vendorId}, ${ids.orgA}, 'Local supplier'),
        (${foreignVendorId}, ${ids.orgB}, 'Other org supplier')`;
      await tx`INSERT INTO vendor_quotes (org_id, event_id, vendor_id, quote_amount, prior_year_amount)
        VALUES
          (${ids.orgA}, ${ids.main}, ${vendorId}, 500, 450),
          (${ids.orgA}, ${ids.regional}, ${vendorId}, 200, 450)`;
      await tx`INSERT INTO budget_items
        (org_id, event_id, vendor_id, description, category, estimated_amount, actual_amount, year)
        VALUES
          (${ids.orgA}, ${ids.main}, ${vendorId}, 'Main event supplies', 'infrastructure', 500, 300, NULL),
          (${ids.orgA}, ${ids.regional}, ${vendorId}, 'Regional supplies', 'kitchen', 200, 150, NULL),
          (${ids.orgB}, ${ids.foreign}, ${foreignVendorId}, 'Other org supplies', 'infrastructure', 90, 50, NULL),
          (${ids.orgA}, NULL, ${vendorId}, 'Legacy annual budget', 'other', 1000, 900, 2027)`;
      await tx`INSERT INTO vendor_payments (org_id, event_id, vendor_id, amount, status)
        VALUES
          (${ids.orgA}, ${ids.main}, ${vendorId}, 500, 'paid'),
          (${ids.orgA}, ${ids.main}, ${vendorId}, 125, 'pending'),
          (${ids.orgA}, ${ids.regional}, ${vendorId}, 200, 'paid'),
          (${ids.orgB}, ${ids.foreign}, ${foreignVendorId}, 90, 'paid'),
          (${ids.orgA}, NULL, ${vendorId}, 75, 'paid')`;

      const eventVendorPayments = await tx`SELECT event_id, vendor_id, total_payments::int, paid_count::int,
        pending_count::int, overdue_count::int, total_amount::numeric AS total_amount,
        paid_amount::numeric AS paid_amount, outstanding_amount::numeric AS outstanding_amount
        FROM event_vendor_payment_summary WHERE org_id = ${ids.orgA}`;
      expect(eventVendorPayments).toHaveLength(2);
      expect(eventVendorPayments).toEqual(
        expect.arrayContaining([
          {
            event_id: ids.main,
            vendor_id: vendorId,
            total_payments: 2,
            paid_count: 1,
            pending_count: 1,
            overdue_count: 0,
            total_amount: "625.00",
            paid_amount: "500.00",
            outstanding_amount: "125.00",
          },
          {
            event_id: ids.regional,
            vendor_id: vendorId,
            total_payments: 1,
            paid_count: 1,
            pending_count: 0,
            overdue_count: 0,
            total_amount: "200.00",
            paid_amount: "200.00",
            outstanding_amount: "0",
          },
        ]),
      );
      const annualVendorPayments = await tx`SELECT total_payments::int, total_amount::numeric AS total_amount
        FROM vendor_payment_summary WHERE vendor_id = ${vendorId}`;
      expect(annualVendorPayments).toEqual([{ total_payments: 4, total_amount: "900.00" }]);
      const eventVendorPaymentGrants = await tx`SELECT
        has_table_privilege('anon', 'public.event_vendor_payment_summary', 'SELECT') AS anon_select,
        has_table_privilege('authenticated', 'public.event_vendor_payment_summary', 'SELECT') AS auth_select,
        has_table_privilege('rls_client', 'public.event_vendor_payment_summary', 'SELECT') AS rls_select,
        has_table_privilege('service_role', 'public.event_vendor_payment_summary', 'SELECT') AS service_select`;
      expect(eventVendorPaymentGrants).toEqual([
        { anon_select: false, auth_select: false, rls_select: false, service_select: true },
      ]);

      const eventBudgetYears =
        await tx`SELECT DISTINCT year FROM budget_items WHERE org_id = ${ids.orgA} AND event_id IS NOT NULL`;
      expect(eventBudgetYears).toEqual([{ year: null }]);

      const eventBudgetRows = await tx`SELECT event_id, category::text, total_estimated::numeric AS total_estimated,
        total_actual::numeric AS total_actual, variance::numeric AS variance
        FROM event_budget_summary WHERE org_id = ${ids.orgA} ORDER BY category`;
      expect(eventBudgetRows).toEqual([
        {
          event_id: ids.main,
          category: "infrastructure",
          total_estimated: "500.00",
          total_actual: "300.00",
          variance: "200.00",
        },
        {
          event_id: ids.regional,
          category: "kitchen",
          total_estimated: "200.00",
          total_actual: "150.00",
          variance: "50.00",
        },
      ]);
      const eventBudgetTotals = await tx`SELECT event_id, total_budget::numeric AS total_budget,
        total_spent::numeric AS total_spent, remaining::numeric AS remaining
        FROM event_budget_totals WHERE org_id = ${ids.orgA}
        AND event_id IN (${ids.main}, ${ids.regional}, ${ids.third})`;
      expect(eventBudgetTotals).toHaveLength(3);
      expect(eventBudgetTotals).toEqual(
        expect.arrayContaining([
          { event_id: ids.main, total_budget: "500.00", total_spent: "300.00", remaining: "200.00" },
          { event_id: ids.regional, total_budget: "200.00", total_spent: "150.00", remaining: "50.00" },
          { event_id: ids.third, total_budget: "0", total_spent: "0", remaining: "0" },
        ]),
      );
      const annualBudgetTotal = await tx`SELECT total_budget::numeric AS total_budget
        FROM budget_totals WHERE org_id = ${ids.orgA} AND year = 2027`;
      expect(annualBudgetTotal).toEqual([{ total_budget: "1000.00" }]);

      const eventBudgetBrowserGrants = await tx`SELECT
        has_table_privilege('anon', 'public.event_budget_summary', 'SELECT') AS anon_summary_select,
        has_table_privilege('authenticated', 'public.event_budget_summary', 'SELECT') AS auth_summary_select,
        has_table_privilege('rls_client', 'public.event_budget_summary', 'SELECT') AS rls_summary_select,
        has_table_privilege('anon', 'public.event_budget_totals', 'SELECT') AS anon_totals_select,
        has_table_privilege('authenticated', 'public.event_budget_totals', 'SELECT') AS auth_totals_select,
        has_table_privilege('rls_client', 'public.event_budget_totals', 'SELECT') AS rls_totals_select,
        has_table_privilege('service_role', 'public.event_budget_summary', 'SELECT') AS service_summary_select,
        has_table_privilege('service_role', 'public.event_budget_totals', 'SELECT') AS service_totals_select`;
      expect(eventBudgetBrowserGrants).toEqual([
        {
          anon_summary_select: false,
          auth_summary_select: false,
          rls_summary_select: false,
          anon_totals_select: false,
          auth_totals_select: false,
          rls_totals_select: false,
          service_summary_select: true,
          service_totals_select: true,
        },
      ]);

      await expect(
        tx.savepoint(
          (sp) => sp`INSERT INTO budget_items (org_id, event_id, vendor_id, description)
            VALUES (${ids.orgA}, ${ids.main}, ${foreignVendorId}, 'Cross-org expense')`,
        ),
      ).rejects.toMatchObject({ code: "23503" });
      await expect(
        tx.savepoint(
          (sp) => sp`INSERT INTO budget_items (org_id, event_id, description)
            VALUES (${ids.orgA}, ${ids.foreign}, 'Cross-org event expense')`,
        ),
      ).rejects.toMatchObject({ code: "23503" });
    });
  });

  it("limits discount event eligibility reads by the authenticated profile org", async () => {
    await fixture(async (tx) => {
      const codeA = randomUUID();
      const codeB = randomUUID();
      await tx`INSERT INTO discount_codes (id, org_id, code, discount_type, discount_value) VALUES
        (${codeA}, ${ids.orgA}, 'ORG-A-CODE', 'fixed', 5),
        (${codeB}, ${ids.orgB}, 'ORG-B-CODE', 'fixed', 5)`;
      await tx`INSERT INTO discount_code_events (org_id, discount_code_id, event_id) VALUES
        (${ids.orgA}, ${codeA}, ${ids.main}),
        (${ids.orgB}, ${codeB}, ${ids.foreign})`;

      await session(tx, ids.memberA);
      const rows = await tx`SELECT org_id, event_id FROM discount_code_events`;
      expect(rows).toEqual([{ org_id: ids.orgA, event_id: ids.main }]);
    });
  });

  it("rejects shelter assignments whose declared event differs from the placement", async () => {
    await fixture(async (tx) => {
      const shelterId = randomUUID();
      await tx`INSERT INTO event_participations (org_id, event_id, profile_id, status)
        VALUES (${ids.orgA}, ${ids.main}, ${ids.memberA}, 'confirmed')`;
      await tx`INSERT INTO shelters (id, org_id, event_id, shelter_type, owner_user_id)
        VALUES (${shelterId}, ${ids.orgA}, ${ids.main}, 'tent', ${ids.memberA})`;
      await expect(tx`INSERT INTO shelter_assignments (org_id, event_id, shelter_id, user_id)
        VALUES (${ids.orgA}, ${ids.regional}, ${shelterId}, ${ids.memberA})`).rejects.toMatchObject({ code: "23503" });
    });
  });

  it("inherits a shelter event and requires participation when assignment event is omitted", async () => {
    await fixture(async (tx) => {
      const shelterId = randomUUID();
      await tx`INSERT INTO event_participations (org_id, event_id, profile_id, status)
        VALUES (${ids.orgA}, ${ids.main}, ${ids.memberA}, 'confirmed')`;
      await tx`INSERT INTO shelters (id, org_id, event_id, shelter_type, owner_user_id)
        VALUES (${shelterId}, ${ids.orgA}, ${ids.main}, 'tent', ${ids.memberA})`;
      await expect(
        tx.savepoint(
          (sp) => sp`INSERT INTO shelter_assignments (org_id, shelter_id, user_id)
          VALUES (${ids.orgA}, ${shelterId}, ${ids.adminA})`,
        ),
      ).rejects.toMatchObject({ code: "23503" });

      await tx`INSERT INTO shelter_assignments (org_id, shelter_id, user_id)
        VALUES (${ids.orgA}, ${shelterId}, ${ids.memberA})`;
      expect(await tx`SELECT event_id FROM shelter_assignments WHERE shelter_id = ${shelterId}`).toMatchObject([
        { event_id: ids.main },
      ]);
    });
  });

  it("prevents assigning one physical bike to overlapping event windows", async () => {
    await fixture(async (tx) => {
      const overlapId = randomUUID();
      const typeId = randomUUID();
      const bikeId = randomUUID();
      await tx`INSERT INTO events (id, org_id, slug, name, status, start_date, end_date, timezone)
        VALUES (${overlapId}, ${ids.orgA}, 'overlap', 'Overlapping regional event', 'published',
          '2027-12-29', '2028-01-01', 'UTC')`;
      await tx`INSERT INTO event_participations (org_id, event_id, profile_id, status) VALUES
        (${ids.orgA}, ${ids.main}, ${ids.memberA}, 'confirmed'),
        (${ids.orgA}, ${overlapId}, ${ids.memberA}, 'confirmed')`;
      await tx`INSERT INTO bike_types (id, org_id, name) VALUES (${typeId}, ${ids.orgA}, 'Fixture bike')`;
      await tx`INSERT INTO bike_inventory (id, org_id, bike_id, type_id)
        VALUES (${bikeId}, ${ids.orgA}, ${`bike-${bikeId}`}, ${typeId})`;
      await tx`INSERT INTO bike_rentals (org_id, event_id, member_id, bike_id, type_id, status)
        VALUES (${ids.orgA}, ${ids.main}, ${ids.memberA}, ${bikeId}, ${typeId}, 'reserved')`;

      await expect(tx`INSERT INTO bike_rentals (org_id, event_id, member_id, bike_id, type_id, status)
        VALUES (${ids.orgA}, ${overlapId}, ${ids.memberA}, ${bikeId}, ${typeId}, 'reserved')`).rejects.toMatchObject({
        code: "23P01",
      });
    });
  });

  it("revalidates bike reservations when event dates change", async () => {
    await fixture(async (tx) => {
      const typeId = randomUUID();
      const bikeId = randomUUID();
      await tx`INSERT INTO event_participations (org_id, event_id, profile_id, status) VALUES
        (${ids.orgA}, ${ids.main}, ${ids.memberA}, 'confirmed'),
        (${ids.orgA}, ${ids.regional}, ${ids.memberA}, 'confirmed')`;
      await tx`INSERT INTO bike_types (id, org_id, name) VALUES (${typeId}, ${ids.orgA}, 'Fixture bike')`;
      await tx`INSERT INTO bike_inventory (id, org_id, bike_id, type_id)
        VALUES (${bikeId}, ${ids.orgA}, ${`bike-${bikeId}`}, ${typeId})`;
      await tx`INSERT INTO bike_rentals (org_id, event_id, member_id, bike_id, type_id, status)
        VALUES
          (${ids.orgA}, ${ids.main}, ${ids.memberA}, ${bikeId}, ${typeId}, 'reserved'),
          (${ids.orgA}, ${ids.regional}, ${ids.memberA}, ${bikeId}, ${typeId}, 'reserved')`;

      await expect(tx`UPDATE events SET start_date = '2027-12-29', end_date = '2028-01-01'
        WHERE id = ${ids.regional}`).rejects.toMatchObject({ code: "23P01" });
    });
  });

  it("serializes a phase extension of an empty event with a concurrent bike rental", async () => {
    await withCommittedBikeRaceParents(async ({ orgId, userId, eventA, bikeId, typeId }) => {
      if (!client) throw new Error("Missing isolated runtime database");
      let phaseReady!: () => void;
      let releasePhase!: () => void;
      const phaseIsReady = new Promise<void>((resolve) => {
        phaseReady = resolve;
      });
      const allowPhaseCommit = new Promise<void>((resolve) => {
        releasePhase = resolve;
      });

      const phaseUpdate = client.begin(async (tx) => {
        await tx`SELECT 1 FROM events WHERE org_id = ${orgId} AND id = ${eventA} FOR UPDATE`;
        await tx`INSERT INTO event_phases (org_id, event_id, key, label, start_date, end_date)
          VALUES (${orgId}, ${eventA}, 'extended', 'Extended phase', '2027-03-09', '2027-03-11')`;
        phaseReady();
        await allowPhaseCommit;
      });

      await phaseIsReady;
      let contenderPid = 0;
      const rentalAttempt = client
        .begin(async (tx) => {
          await tx`SET LOCAL lock_timeout = '5s'`;
          const [backend] = await tx`SELECT pg_backend_pid() AS pid`;
          contenderPid = backend.pid;
          await tx`INSERT INTO bike_rentals (org_id, event_id, member_id, bike_id, type_id, status)
            VALUES (${orgId}, ${eventA}, ${userId}, ${bikeId}, ${typeId}, 'reserved')`;
        })
        .then(
          () => ({ ok: true as const }),
          (error: unknown) => ({ ok: false as const, error }),
        );

      let waitingForLock = false;
      for (let attempt = 0; attempt < 100 && !waitingForLock; attempt += 1) {
        if (contenderPid) {
          const [activity] = await client`SELECT wait_event_type FROM pg_stat_activity WHERE pid = ${contenderPid}`;
          waitingForLock = activity?.wait_event_type === "Lock";
        }
        if (!waitingForLock) await delay(10);
      }
      releasePhase();
      await phaseUpdate;
      const outcome = await rentalAttempt;

      expect(waitingForLock).toBe(true);
      expect(outcome.ok).toBe(false);
      if (!outcome.ok) expect(outcome.error).toMatchObject({ code: "23P01" });
    });
  });

  it("keeps member checklist progress independent for same-year events", async () => {
    await fixture(async (tx) => {
      const categoryId = randomUUID();
      const itemId = randomUUID();
      await tx`INSERT INTO event_participations (org_id, event_id, profile_id, status) VALUES
        (${ids.orgA}, ${ids.main}, ${ids.memberA}, 'confirmed'),
        (${ids.orgA}, ${ids.regional}, ${ids.memberA}, 'confirmed')`;
      await tx`INSERT INTO checklist_categories (id, org_id, name) VALUES (${categoryId}, ${ids.orgA}, 'Preparation')`;
      await tx`INSERT INTO checklist_items (id, org_id, category_id, name)
        VALUES (${itemId}, ${ids.orgA}, ${categoryId}, 'Pack essentials')`;
      await tx`INSERT INTO member_checklist_progress (org_id, event_id, user_id, item_id, year) VALUES
        (${ids.orgA}, ${ids.main}, ${ids.memberA}, ${itemId}, NULL),
        (${ids.orgA}, ${ids.regional}, ${ids.memberA}, ${itemId}, NULL)`;
      await tx`INSERT INTO member_custom_checklist_items (org_id, event_id, user_id, category_id, name, year) VALUES
        (${ids.orgA}, ${ids.main}, ${ids.memberA}, ${categoryId}, 'Bring my own gloves', NULL),
        (${ids.orgA}, ${ids.regional}, ${ids.memberA}, ${categoryId}, 'Bring my own gloves', NULL)`;

      expect(await tx`SELECT id FROM member_checklist_progress WHERE user_id = ${ids.memberA}`).toHaveLength(2);
      expect(await tx`SELECT id FROM member_custom_checklist_items WHERE user_id = ${ids.memberA}`).toHaveLength(2);
      await expect(tx`INSERT INTO member_checklist_progress (org_id, event_id, user_id, item_id, year)
        VALUES (${ids.orgA}, ${ids.main}, ${ids.memberA}, ${itemId}, NULL)`).rejects.toMatchObject({ code: "23505" });
    });
  });

  it("reuses organization commitment and add-on definitions across event selections", async () => {
    await fixture(async (tx) => {
      const commitmentId = randomUUID();
      const addOnId = randomUUID();
      await tx`INSERT INTO event_participations (org_id, event_id, profile_id, status) VALUES
        (${ids.orgA}, ${ids.main}, ${ids.memberA}, 'confirmed'),
        (${ids.orgA}, ${ids.regional}, ${ids.memberA}, 'confirmed')`;
      await tx`INSERT INTO commitments (id, org_id, name, display_name, data_type, year)
        VALUES (${commitmentId}, ${ids.orgA}, 'reusable-shift-minimum', 'Shift minimum', 'integer', NULL)`;
      await tx`INSERT INTO add_ons (id, org_id, name, display_name, purchase_method, year)
        VALUES (${addOnId}, ${ids.orgA}, 'reusable-tshirt', 'T-shirt', 'none', NULL)`;
      await tx`INSERT INTO member_commitments (org_id, event_id, member_id, commitment_id, value, year) VALUES
        (${ids.orgA}, ${ids.main}, ${ids.memberA}, ${commitmentId}, '2'::jsonb, NULL),
        (${ids.orgA}, ${ids.regional}, ${ids.memberA}, ${commitmentId}, '3'::jsonb, NULL)`;
      await tx`INSERT INTO member_add_ons (org_id, event_id, member_id, add_on_id, status, source, year) VALUES
        (${ids.orgA}, ${ids.main}, ${ids.memberA}, ${addOnId}, 'pending', 'admin_attestation', NULL),
        (${ids.orgA}, ${ids.regional}, ${ids.memberA}, ${addOnId}, 'pending', 'admin_attestation', NULL)`;

      expect(await tx`SELECT event_id FROM member_commitments WHERE commitment_id = ${commitmentId}`).toHaveLength(2);
      expect(await tx`SELECT event_id FROM member_add_ons WHERE add_on_id = ${addOnId}`).toHaveLength(2);
      await expect(tx`INSERT INTO member_add_ons (org_id, event_id, member_id, add_on_id, status, source, year)
        VALUES (${ids.orgA}, ${ids.main}, ${ids.memberA}, ${addOnId}, 'pending', 'admin_attestation', NULL)`).rejects.toMatchObject(
        { code: "23505" },
      );
    });
  });

  it("limits event commitment and add-on selections to the event's own or reusable definitions", async () => {
    await fixture(async (tx) => {
      const def = { reusable: randomUUID(), sameEvent: randomUUID(), otherEvent: randomUUID(), otherOrg: randomUUID() };
      const addOn = {
        reusable: randomUUID(),
        sameEvent: randomUUID(),
        otherEvent: randomUUID(),
        otherOrg: randomUUID(),
      };
      await tx`INSERT INTO event_participations (org_id, event_id, profile_id, status)
        VALUES (${ids.orgA}, ${ids.main}, ${ids.memberA}, 'confirmed')`;
      await tx`INSERT INTO commitments (id, org_id, event_id, name, display_name, data_type, year) VALUES
        (${def.reusable}, ${ids.orgA}, NULL, 'scope-reusable', 'Reusable', 'integer', NULL),
        (${def.sameEvent}, ${ids.orgA}, ${ids.main}, 'scope-main', 'Main only', 'integer', NULL),
        (${def.otherEvent}, ${ids.orgA}, ${ids.regional}, 'scope-regional', 'Regional only', 'integer', NULL),
        (${def.otherOrg}, ${ids.orgB}, NULL, 'scope-foreign', 'Other org', 'integer', NULL)`;
      await tx`INSERT INTO add_ons (id, org_id, event_id, name, display_name, purchase_method, year) VALUES
        (${addOn.reusable}, ${ids.orgA}, NULL, 'scope-reusable', 'Reusable', 'none', NULL),
        (${addOn.sameEvent}, ${ids.orgA}, ${ids.main}, 'scope-main', 'Main only', 'none', NULL),
        (${addOn.otherEvent}, ${ids.orgA}, ${ids.regional}, 'scope-regional', 'Regional only', 'none', NULL),
        (${addOn.otherOrg}, ${ids.orgB}, NULL, 'scope-foreign', 'Other org', 'none', NULL)`;
      const selectCommitment = (sql: postgres.TransactionSql, commitmentId: string) =>
        sql`INSERT INTO member_commitments (org_id, event_id, member_id, commitment_id, value, year)
          VALUES (${ids.orgA}, ${ids.main}, ${ids.memberA}, ${commitmentId}, '1'::jsonb, NULL)`;
      const selectAddOn = (sql: postgres.TransactionSql, addOnId: string) =>
        sql`INSERT INTO member_add_ons (org_id, event_id, member_id, add_on_id, status, source, year)
          VALUES (${ids.orgA}, ${ids.main}, ${ids.memberA}, ${addOnId}, 'pending', 'admin_attestation', NULL)`;

      // (a) reusable organization definition and (b) the event's own definition are accepted.
      await selectCommitment(tx, def.reusable);
      await selectCommitment(tx, def.sameEvent);
      await selectAddOn(tx, addOn.reusable);
      await selectAddOn(tx, addOn.sameEvent);
      expect(await tx`SELECT 1 FROM member_commitments WHERE member_id = ${ids.memberA}`).toHaveLength(2);
      expect(await tx`SELECT 1 FROM member_add_ons WHERE member_id = ${ids.memberA}`).toHaveLength(2);

      // (c) another event's definition and (d) another org's definition are rejected.
      for (const commitmentId of [def.otherEvent, def.otherOrg]) {
        await expect(tx.savepoint((sp) => selectCommitment(sp, commitmentId))).rejects.toMatchObject({
          code: "23503",
          constraint_name: "member_commitments_commitment_same_event_fkey",
        });
      }
      for (const addOnId of [addOn.otherEvent, addOn.otherOrg]) {
        await expect(tx.savepoint((sp) => selectAddOn(sp, addOnId))).rejects.toMatchObject({
          code: "23503",
          constraint_name: "member_add_ons_add_on_same_event_fkey",
        });
      }

      // Re-pointing an accepted selection at another event's definition is rejected too.
      await expect(
        tx.savepoint(
          (sp) => sp`UPDATE member_commitments SET commitment_id = ${def.otherEvent}
            WHERE member_id = ${ids.memberA} AND commitment_id = ${def.reusable}`,
        ),
      ).rejects.toMatchObject({ code: "23503" });
    });
  });

  it("freezes a definition's event and year while member selections reference it", async () => {
    await fixture(async (tx) => {
      const referenced = { commitment: randomUUID(), addOn: randomUUID() };
      const unreferenced = { commitment: randomUUID(), addOn: randomUUID() };
      await tx`INSERT INTO event_participations (org_id, event_id, profile_id, status)
        VALUES (${ids.orgA}, ${ids.main}, ${ids.memberA}, 'confirmed')`;
      await tx`INSERT INTO commitments (id, org_id, event_id, name, display_name, data_type, year) VALUES
        (${referenced.commitment}, ${ids.orgA}, NULL, 'frozen-reusable', 'Referenced', 'integer', NULL),
        (${unreferenced.commitment}, ${ids.orgA}, NULL, 'free-reusable', 'Unreferenced', 'integer', NULL)`;
      await tx`INSERT INTO add_ons (id, org_id, event_id, name, display_name, purchase_method, year) VALUES
        (${referenced.addOn}, ${ids.orgA}, NULL, 'frozen-reusable', 'Referenced', 'none', NULL),
        (${unreferenced.addOn}, ${ids.orgA}, NULL, 'free-reusable', 'Unreferenced', 'none', NULL)`;
      await tx`INSERT INTO member_commitments (org_id, event_id, member_id, commitment_id, value, year)
        VALUES (${ids.orgA}, ${ids.main}, ${ids.memberA}, ${referenced.commitment}, '1'::jsonb, NULL)`;
      await tx`INSERT INTO member_add_ons (org_id, event_id, member_id, add_on_id, status, source, year)
        VALUES (${ids.orgA}, ${ids.main}, ${ids.memberA}, ${referenced.addOn}, 'pending', 'admin_attestation', NULL)`;

      // A referenced reusable definition cannot move to another event or to an annual year.
      for (const assignment of [{ event_id: ids.regional }, { year: 2028 }]) {
        await expect(
          tx.savepoint((sp) => sp`UPDATE commitments SET ${sp(assignment)} WHERE id = ${referenced.commitment}`),
        ).rejects.toMatchObject({ code: "23503", constraint_name: "member_commitments_commitment_same_event_fkey" });
        await expect(
          tx.savepoint((sp) => sp`UPDATE add_ons SET ${sp(assignment)} WHERE id = ${referenced.addOn}`),
        ).rejects.toMatchObject({ code: "23503", constraint_name: "member_add_ons_add_on_same_event_fkey" });
      }

      // Edits that keep the scope stay allowed on a referenced definition.
      await tx`UPDATE commitments SET display_name = 'Renamed' WHERE id = ${referenced.commitment}`;
      await tx`UPDATE add_ons SET display_name = 'Renamed' WHERE id = ${referenced.addOn}`;

      // An unreferenced definition may still be re-scoped.
      await tx`UPDATE commitments SET event_id = ${ids.regional} WHERE id = ${unreferenced.commitment}`;
      await tx`UPDATE add_ons SET event_id = ${ids.regional} WHERE id = ${unreferenced.addOn}`;
      expect(await tx`SELECT event_id FROM commitments WHERE id = ${unreferenced.commitment}`).toEqual([
        { event_id: ids.regional },
      ]);
      expect(await tx`SELECT event_id FROM add_ons WHERE id = ${unreferenced.addOn}`).toEqual([
        { event_id: ids.regional },
      ]);
    });
  });

  it("keeps task comments attached to their exact event task", async () => {
    await fixture(async (tx) => {
      const mainTaskId = randomUUID();
      const regionalTaskId = randomUUID();
      const childTaskId = randomUUID();
      await tx`INSERT INTO event_participations (org_id, event_id, profile_id, status) VALUES
        (${ids.orgA}, ${ids.main}, ${ids.memberA}, 'confirmed'),
        (${ids.orgA}, ${ids.regional}, ${ids.memberA}, 'confirmed')`;
      await tx`INSERT INTO tasks (id, org_id, event_id, year, title) VALUES
        (${mainTaskId}, ${ids.orgA}, ${ids.main}, NULL, 'Main event setup'),
        (${regionalTaskId}, ${ids.orgA}, ${ids.regional}, NULL, 'Regional setup')`;
      await tx`INSERT INTO tasks (id, org_id, event_id, year, title, parent_task_id) VALUES
        (${childTaskId}, ${ids.orgA}, ${ids.main}, NULL, 'Place water tanks', ${mainTaskId})`;
      await tx`INSERT INTO task_comments (org_id, event_id, task_id, user_id, content)
        VALUES (${ids.orgA}, ${ids.main}, ${childTaskId}, ${ids.memberA}, 'I can cover this')`;
      await tx`UPDATE tasks SET event_id = ${ids.regional} WHERE id = ${mainTaskId}`;
      expect(await tx`SELECT event_id FROM tasks WHERE id = ${childTaskId}`).toEqual([{ event_id: ids.regional }]);
      expect(await tx`SELECT event_id FROM task_comments WHERE task_id = ${childTaskId}`).toEqual([
        { event_id: ids.regional },
      ]);

      await expect(tx`INSERT INTO task_comments (org_id, event_id, task_id, user_id, content)
        VALUES (${ids.orgA}, NULL, ${childTaskId}, ${ids.memberA}, 'Missing event')`).rejects.toMatchObject({
        code: "23514",
      });
    });
  });

  it("scopes meal records and daily notes to event dates", async () => {
    await fixture(async (tx) => {
      const mainMenuId = randomUUID();
      const regionalMenuId = randomUUID();
      await tx`INSERT INTO menu_items (id, org_id, event_id, year, date, meal_type, name) VALUES
        (${mainMenuId}, ${ids.orgA}, ${ids.main}, NULL, '2028-01-01', 'breakfast', 'Oatmeal'),
        (${regionalMenuId}, ${ids.orgA}, ${ids.regional}, NULL, '2028-01-01', 'breakfast', 'Oatmeal')`;
      await tx`INSERT INTO menu_ingredients (org_id, event_id, menu_item_id, ingredient) VALUES
        (${ids.orgA}, ${ids.main}, ${mainMenuId}, 'Rolled oats')`;
      await tx`INSERT INTO kitchen_daily_notes (org_id, event_id, year, date, notes) VALUES
        (${ids.orgA}, NULL, 2028, '2028-01-01', 'Annual headcount'),
        (${ids.orgA}, ${ids.main}, NULL, '2028-01-01', 'Main event headcount'),
        (${ids.orgA}, ${ids.regional}, NULL, '2028-01-01', 'Regional headcount')`;

      expect(await tx`SELECT event_id FROM kitchen_daily_notes WHERE org_id = ${ids.orgA}`).toHaveLength(3);
      await tx`UPDATE menu_items SET event_id = ${ids.regional} WHERE id = ${mainMenuId}`;
      expect(await tx`SELECT event_id FROM menu_ingredients WHERE menu_item_id = ${mainMenuId}`).toEqual([
        { event_id: ids.regional },
      ]);
      await expect(tx`INSERT INTO menu_ingredients (org_id, event_id, menu_item_id, ingredient)
        VALUES (${ids.orgA}, NULL, ${mainMenuId}, 'Missing event')`).rejects.toMatchObject({ code: "23514" });
    });
  });
});
