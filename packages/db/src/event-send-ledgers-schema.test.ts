import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import { kitchenBriefingSends } from "./schema/kitchen";
import { reminderSends } from "./schema/reminders";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const MIGRATION_RELATIVE = "supabase/migrations/20261104130000_scope_reminder_and_briefing_sends_to_events.sql";

function resolveMigrationPath(): string {
  let dir = process.cwd();
  for (let i = 0; i < 6; i += 1) {
    const candidate = resolve(dir, MIGRATION_RELATIVE);
    if (existsSync(candidate)) {
      return candidate;
    }
    dir = dirname(dir);
  }
  throw new Error(`Could not locate ${MIGRATION_RELATIVE} from ${process.cwd()}`);
}

const migrationSql = readFileSync(resolveMigrationPath(), "utf8");

function uniqueIndexShape(table: Parameters<typeof getTableConfig>[0]) {
  const { indexes, uniqueConstraints } = getTableConfig(table);
  return {
    constraints: uniqueConstraints.map((constraint) => constraint.getName()),
    indexes: indexes
      .filter(({ config }) => config.unique)
      .map(({ config }) => ({
        name: config.name,
        columns: config.columns.map((column) => ("name" in column ? column.name : "")),
      })),
  };
}

// Both halves are asserted so drift in either direction fails: a `pnpm db:pull` against a database
// predating event scope must not silently revert the delivery ledgers to annual/org-only identity.
describe("event-scoped delivery ledgers", () => {
  it("keys reminder_sends by event, keeping a separate legacy identity", () => {
    expect(uniqueIndexShape(reminderSends)).toEqual({
      constraints: [],
      indexes: [
        {
          name: "reminder_sends_legacy_org_type_profile_week_key",
          columns: ["org_id", "type", "profile_id", "iso_week"],
        },
        {
          name: "reminder_sends_event_type_profile_week_key",
          columns: ["org_id", "event_id", "type", "profile_id", "iso_week"],
        },
      ],
    });
  });

  it("keys kitchen_briefing_sends by event, keeping a separate legacy identity", () => {
    expect(uniqueIndexShape(kitchenBriefingSends)).toEqual({
      constraints: [],
      indexes: [
        { name: "kitchen_briefing_sends_legacy_org_date_key", columns: ["org_id", "briefing_date"] },
        { name: "kitchen_briefing_sends_event_date_key", columns: ["org_id", "event_id", "briefing_date"] },
      ],
    });
  });

  it("references events through org-consistent composite keys", () => {
    const reminderFks = getTableConfig(reminderSends).foreignKeys.map((fk) => fk.getName());
    const briefingFks = getTableConfig(kitchenBriefingSends).foreignKeys.map((fk) => fk.getName());
    expect(reminderFks).toEqual(
      expect.arrayContaining(["reminder_sends_event_same_org_fkey", "reminder_sends_participant_same_event_fkey"]),
    );
    expect(briefingFks).toContain("kitchen_briefing_sends_event_same_org_fkey");
    // Deleting an event takes its claim ledger rows with it instead of blocking the delete.
    for (const [table, name] of [
      [reminderSends, "reminder_sends_event_same_org_fkey"],
      [kitchenBriefingSends, "kitchen_briefing_sends_event_same_org_fkey"],
    ] as const) {
      const fk = getTableConfig(table).foreignKeys.find((f) => f.getName() === name);
      expect(fk?.onDelete).toBe("cascade");
    }
    expect(migrationSql).toMatch(
      /reminder_sends_event_same_org_fkey\s+foreign key \(org_id, event_id\) references public\.events\(org_id, id\) on delete cascade/i,
    );
    expect(migrationSql).toMatch(
      /kitchen_briefing_sends_event_same_org_fkey\s+foreign key \(org_id, event_id\) references public\.events\(org_id, id\) on delete cascade/i,
    );
  });

  it("replaces annual/org-only uniqueness with event-sensitive predicates", () => {
    expect(migrationSql).toMatch(/drop constraint reminder_sends_org_type_profile_week_key/i);
    expect(migrationSql).toMatch(/drop constraint kitchen_briefing_sends_org_date_key/i);
    expect(migrationSql).toMatch(
      /create unique index reminder_sends_legacy_org_type_profile_week_key\s+on public\.reminder_sends \(org_id, type, profile_id, iso_week\) where event_id is null/i,
    );
    expect(migrationSql).toMatch(
      /create unique index reminder_sends_event_type_profile_week_key\s+on public\.reminder_sends \(org_id, event_id, type, profile_id, iso_week\) where event_id is not null/i,
    );
    expect(migrationSql).toMatch(
      /create unique index kitchen_briefing_sends_legacy_org_date_key\s+on public\.kitchen_briefing_sends \(org_id, briefing_date\) where event_id is null/i,
    );
    expect(migrationSql).toMatch(
      /create unique index kitchen_briefing_sends_event_date_key\s+on public\.kitchen_briefing_sends \(org_id, event_id, briefing_date\) where event_id is not null/i,
    );
  });
});
