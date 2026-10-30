// @vitest-environment node

import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";

import * as schemaRelations from "../schema/relations";
import * as schema from "../schema/schema";
import { randomUUID } from "node:crypto";

const required = !!process.env.REQUIRE_RLS_TESTS;
const databaseUrl = process.env.DATABASE_URL;
if (required && !databaseUrl) throw new Error("Event requirement tests need an isolated DATABASE_URL");
const client = required && databaseUrl ? postgres(databaseUrl, { max: 2, prepare: false }) : null;
const rollback = new Error("event requirement fixture rollback");

afterAll(async () => {
  await client?.end();
});

describe.skipIf(!required)("event requirement PostgreSQL constraints and RLS", () => {
  it("keeps requirement snapshots and completion evidence scoped to the event and participant", async () => {
    if (!client) throw new Error("Missing isolated runtime database");
    const orm = drizzle(client, { schema: { ...schema, ...schemaRelations } });
    const ids = {
      orgA: randomUUID(),
      orgB: randomUUID(),
      adminA: randomUUID(),
      adminB: randomUUID(),
      memberA: randomUUID(),
      memberB: randomUUID(),
      eventA: randomUUID(),
      eventB: randomUUID(),
      draftEvent: randomUUID(),
      foreignEvent: randomUUID(),
      category: randomUUID(),
      templateItem: randomUUID(),
      requirementA: randomUUID(),
      requirementB: randomUUID(),
      draftRequirement: randomUUID(),
      completion: randomUUID(),
    };

    try {
      await client.begin(async (tx) => {
        await tx`INSERT INTO organizations (id, name, slug) VALUES
          (${ids.orgA}, 'Event requirements A', ${`event-req-a-${ids.orgA}`}),
          (${ids.orgB}, 'Event requirements B', ${`event-req-b-${ids.orgB}`})`;
        await tx`INSERT INTO auth.users (id, email) VALUES
          (${ids.adminA}, ${`admin-a-${ids.adminA}@events.invalid`}),
          (${ids.adminB}, ${`admin-b-${ids.adminB}@events.invalid`}),
          (${ids.memberA}, ${`member-a-${ids.memberA}@events.invalid`}),
          (${ids.memberB}, ${`member-b-${ids.memberB}@events.invalid`})`;
        await tx`INSERT INTO profiles (id, org_id, supabase_user_id, referral_code, role, status) VALUES
          (${ids.adminA}, ${ids.orgA}, ${ids.adminA}, ${ids.adminA.slice(0, 12)}, 'admin', 'active'),
          (${ids.memberA}, ${ids.orgA}, ${ids.memberA}, ${ids.memberA.slice(0, 12)}, 'member', 'active'),
          (${ids.memberB}, ${ids.orgA}, ${ids.memberB}, ${ids.memberB.slice(0, 12)}, 'member', 'active'),
          (${ids.adminB}, ${ids.orgB}, ${ids.adminB}, ${ids.adminB.slice(0, 12)}, 'admin', 'active')`;
        await tx`INSERT INTO events (id, org_id, slug, name, status, start_date, end_date, timezone) VALUES
          (${ids.eventA}, ${ids.orgA}, 'event-a', 'Event A', 'published', '2027-06-01', '2027-06-02', 'UTC'),
          (${ids.eventB}, ${ids.orgA}, 'event-b', 'Event B', 'published', '2027-07-01', '2027-07-02', 'UTC'),
          (${ids.draftEvent}, ${ids.orgA}, 'event-draft', 'Draft event', 'draft', NULL, NULL, NULL),
          (${ids.foreignEvent}, ${ids.orgB}, 'event-a', 'Foreign event', 'published', '2027-08-01', '2027-08-02', 'UTC')`;
        await tx`INSERT INTO checklist_categories (id, org_id, name) VALUES (${ids.category}, ${ids.orgA}, 'Preparation')`;
        await tx`INSERT INTO checklist_items (id, org_id, category_id, name, notes, priority) VALUES
          (${ids.templateItem}, ${ids.orgA}, ${ids.category}, 'Orientation', 'Read the safety guide', 'must')`;
        await tx`INSERT INTO event_requirements (
            id, org_id, event_id, template_item_id, title, description, required, template_version
          ) VALUES
          (${ids.requirementA}, ${ids.orgA}, ${ids.eventA}, ${ids.templateItem}, 'Orientation', 'Event A snapshot', true, 2),
          (${ids.requirementB}, ${ids.orgA}, ${ids.eventB}, ${ids.templateItem}, 'Orientation', 'Event B snapshot', false, 1),
          (${ids.draftRequirement}, ${ids.orgA}, ${ids.draftEvent}, ${ids.templateItem}, 'Draft requirement', 'Private draft', true, 1)`;
        await tx`INSERT INTO event_participations (org_id, event_id, profile_id, status) VALUES
          (${ids.orgA}, ${ids.eventA}, ${ids.memberA}, 'confirmed'),
          (${ids.orgA}, ${ids.draftEvent}, ${ids.memberA}, 'confirmed'),
          (${ids.orgA}, ${ids.eventB}, ${ids.memberB}, 'confirmed')`;
        await tx`INSERT INTO event_requirement_completions (
            id, org_id, event_id, requirement_id, profile_id, completed_by_profile_id, requirement_version
          ) VALUES (
            ${ids.completion}, ${ids.orgA}, ${ids.eventA}, ${ids.requirementA}, ${ids.memberA}, ${ids.adminA}, 2
          )`;

        await expect(
          tx.savepoint(
            (sp) => sp`INSERT INTO event_requirement_completions (
              org_id, event_id, requirement_id, profile_id, completed_by_profile_id, requirement_version
            ) VALUES (
              ${ids.orgA}, ${ids.eventA}, ${ids.requirementA}, ${ids.memberB}, ${ids.memberA}, 2
            )`,
          ),
        ).rejects.toThrow(/event_requirement_completions_participant_same_event_fkey/);

        await tx`SET LOCAL ROLE authenticated`;
        await tx`SELECT set_config(
          'request.jwt.claims',
          ${JSON.stringify({ sub: ids.memberA, role: "authenticated" })},
          true
        )`;
        const participantRequirements = await tx`
          SELECT event_id, title, description, required
          FROM event_requirements
          ORDER BY event_id
        `;
        expect(participantRequirements).toEqual([
          { event_id: ids.eventA, title: "Orientation", description: "Event A snapshot", required: true },
        ]);
        expect(await tx`SELECT id FROM event_requirement_completions`).toEqual([{ id: ids.completion }]);
        expect(
          await tx`SELECT has_table_privilege(current_user, 'public.event_requirement_completions', 'INSERT') AS can_insert`,
        ).toEqual([{ can_insert: false }]);
        await expect(
          tx.savepoint(
            (sp) => sp`INSERT INTO event_requirement_completions (
              org_id, event_id, requirement_id, profile_id, completed_by_profile_id, requirement_version
            ) VALUES (
              ${ids.orgA}, ${ids.eventA}, ${ids.requirementA}, ${ids.memberA}, ${ids.memberA}, 2
            )`,
          ),
        ).rejects.toThrow(/permission denied/);

        await tx`RESET ROLE`;
        await tx`SELECT set_config(
          'request.jwt.claims',
          ${JSON.stringify({ sub: ids.adminA, role: "authenticated" })},
          true
        )`;
        await tx`SET LOCAL ROLE authenticated`;
        const adminEventIds = await tx`SELECT event_id FROM event_requirements`;
        expect(adminEventIds.map((row) => row.event_id).sort()).toEqual(
          [ids.eventA, ids.eventB, ids.draftEvent].sort(),
        );
        expect(await tx`SELECT id FROM event_requirement_completions`).toEqual([{ id: ids.completion }]);

        await tx`RESET ROLE`;
        await tx`DELETE FROM profiles WHERE id = ${ids.adminA}`;
        expect(
          await tx`SELECT completed_by_profile_id FROM event_requirement_completions WHERE id = ${ids.completion}`,
        ).toEqual([{ completed_by_profile_id: null }]);

        await tx`SELECT set_config(
          'request.jwt.claims',
          ${JSON.stringify({ sub: ids.adminB, role: "authenticated" })},
          true
        )`;
        await tx`SET LOCAL ROLE authenticated`;
        expect(await tx`SELECT id FROM event_requirements`).toEqual([]);
        expect(await tx`SELECT id FROM event_requirement_completions`).toEqual([]);
        throw rollback;
      });
    } catch (error) {
      if (error !== rollback) throw error;
    }

    await expect(
      orm.query.events.findFirst({
        where: eq(schema.events.id, ids.eventA),
        with: { eventRequirementCompletions: true },
      }),
    ).resolves.toBeUndefined();
  });
});
