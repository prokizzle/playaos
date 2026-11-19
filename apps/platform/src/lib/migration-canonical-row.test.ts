// @vitest-environment node
/**
 * The importer's pre-checks read a row's member, parent and code ids through the writer's own row
 * (`canonicalTargetRow`), so the id a check sees is the id the insert writes, whatever spelling and
 * case the plan gave it (Copilot 4553531138, 4553531442, 4553531225, 4553531274).
 */
import { describe, expect, it, vi } from "vitest";

import { canonicalTargetRow, toDrizzleRow } from "./migration-column-remap";
import type { TargetTableName } from "./migration-mapping-types";
import { applyInheritedEvent, applyYearEventParticipation } from "./migration-participation";
import type { TargetRow } from "./migration-runner";
import { canonicalRowFor, profileReferenceColumns, TARGET_TABLE_OBJECTS } from "./migration-target-schema";
import { attributeTierEvents } from "./migration-year-event";

const UPPER = "AAAAAAAA-BBBB-4CCC-8DDD-EEEEEEEEEEEE";
const LOWER = UPPER.toLowerCase();
const OTHER = "11111111-2222-4333-8444-555555555555";

/** The value the writer's insert gives `prop` (`insertChunk`: canonical row, then Drizzle keys). */
function inserted(table: TargetTableName, row: TargetRow, prop: string): unknown {
  const target = TARGET_TABLE_OBJECTS[table];
  return toDrizzleRow(target, canonicalTargetRow(target, row))[prop];
}

/** Both spellings of one column: the alias alone, the DB name alone, and both (the alias wins). */
function spellings(prop: string, column: string, id: string): TargetRow[] {
  return [{ [prop]: id }, { [column]: id }, { [prop]: id, [column]: OTHER }];
}

describe("canonicalTargetRow", () => {
  it("keys by DB column, lets the property-form alias win, lowercases uuids and keeps unknown keys", () => {
    const row = canonicalTargetRow(TARGET_TABLE_OBJECTS.sap_assignments, {
      userId: UPPER,
      user_id: OTHER,
      event_id: "EVENT-ID",
      extra: "kept",
    });

    expect(row).toEqual({ user_id: LOWER, event_id: "event-id", extra: "kept" });
  });

  it("is idempotent, so the writer may apply it to a row a pre-check already read", () => {
    const once = canonicalRowFor("shift_signups", { shiftId: UPPER, userId: UPPER });

    expect(canonicalRowFor("shift_signups", once)).toEqual(once);
  });
});

describe("a pre-check sees the id the insert writes", () => {
  it.each(spellings("userId", "user_id", UPPER))("group B member %j", async (member) => {
    const load = vi.fn(async () => new Set<string>());
    const row = { id: "r1", event_id: "event-1", ...member };

    await applyYearEventParticipation("sap_assignments", [{ sourceUuid: "s1", row }], load, String, []);

    expect(load).toHaveBeenCalledWith(["event-1"], [inserted("sap_assignments", row, "userId")]);
    expect(inserted("sap_assignments", row, "userId")).toBe(LOWER);
  });

  it.each(spellings("shiftId", "shift_id", UPPER))("group C parent %j", async (parent) => {
    const loadParents = vi.fn(async () => new Map<string, string | null>());
    const row = { id: "r1", user_id: OTHER, ...parent };

    await applyInheritedEvent("shift_signups", [{ sourceUuid: "s1", row }], loadParents, undefined, []);

    expect(loadParents).toHaveBeenCalledWith("shifts", [inserted("shift_signups", row, "shiftId")]);
    expect(inserted("shift_signups", row, "shiftId")).toBe(LOWER);
  });

  it.each(spellings("userId", "user_id", UPPER))("group C member %j", async (member) => {
    const load = vi.fn(async () => new Set<string>());
    const row = { id: "r1", shift_id: OTHER, ...member };

    await applyInheritedEvent(
      "shift_signups",
      [{ sourceUuid: "s1", row }],
      async () => new Map([[OTHER, "event-1"]]),
      load,
      [],
    );

    expect(load).toHaveBeenCalledWith(["event-1"], [inserted("shift_signups", row, "userId")]);
  });

  it.each(spellings("feeTierId", "fee_tier_id", UPPER))("fee tier %j", async (tier) => {
    const loadTiers = vi.fn(async () => new Map<string, string | null>());
    const row = { id: "r1", user_id: OTHER, ...tier };

    await attributeTierEvents("fee_assignments", [{ sourceUuid: "s1", row }], loadTiers, []);

    expect(loadTiers).toHaveBeenCalledWith([inserted("fee_assignments", row, "feeTierId")]);
  });

  it.each(spellings("discountCodeId", "discount_code_id", UPPER))("scholarship code %j", (code) => {
    const row = { id: "r1", event_id: "event-1", ...code };

    // The writer links `discount_code_events` from this row (`linkScholarshipCodeEvents`).
    expect(canonicalRowFor("scholarships", row).discount_code_id).toBe(inserted("scholarships", row, "discountCodeId"));
    expect(inserted("scholarships", row, "discountCodeId")).toBe(LOWER);
  });

  it("a kept row carries the canonical ids on to the writer", async () => {
    const [kept] = await applyYearEventParticipation(
      "sap_assignments",
      [{ sourceUuid: "s1", row: { id: "r1", event_id: "event-1", userId: UPPER } }],
      async () => new Set([`event-1:${LOWER}`]),
      String,
      [],
    );

    expect(kept?.row).toEqual({ id: "r1", event_id: "event-1", user_id: LOWER });
  });
});

// The writer locks these profiles before any event (Copilot 4554531031), so the list must come from the
// schema's real foreign keys, not a hand-kept copy.
describe("profileReferenceColumns", () => {
  it.each([
    ["shift_signups", ["user_id"]],
    ["meeting_rsvps", ["user_id"]],
    ["document_signatures", ["user_id"]],
    ["fee_assignments", ["user_id"]],
    ["scholarships", ["user_id"]],
    ["shelter_payer_requests", ["payer_id", "requester_id"]],
  ] as const)("names %s's profile foreign keys", (table, columns) => {
    expect(profileReferenceColumns(table)).toEqual(expect.arrayContaining([...columns]));
  });

  it("names no column of a table without a profile key", () => {
    expect(profileReferenceColumns("givebutter_widgets")).toEqual([]);
  });
});
