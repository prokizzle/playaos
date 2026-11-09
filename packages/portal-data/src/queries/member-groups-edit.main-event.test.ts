import { getTableName } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A leader's date edit runs the REAL writeParticipation (playa-0i3qp.11.2.22) against a fake
 * transaction, so the seat release is covered end to end: writeParticipation releases the
 * member's event seats after any WRITTEN participation (releaseEventShiftSeats then no-ops while
 * the member still attends, see release-event-seats.test.ts), and never when the member has no
 * participation. The annual mirror itself is covered in participation/write.test.ts.
 */
const { calls, tx, releaseSeats } = vi.hoisted(() => {
  const calls = {
    selectResults: [] as unknown[][],
    /** The status rows `assertEventWritable` reads, apart from `selectResults` so their order is free. */
    eventStatus: [] as unknown[][],
    /** Every write and the seat release, in the order they ran. */
    order: [] as string[],
    updates: [] as { table: string; values: Record<string, unknown> }[],
    audits: [] as unknown[],
  };
  const tx = {
    // lockMemberYear's pg_advisory_xact_lock.
    execute: async () => [],
    select: () => {
      const chain = {
        from: () => chain,
        leftJoin: () => chain,
        where: () => chain,
        for: () => chain,
        // Only assertEventWritable chains `.for("share")` after `.limit(1)`; it reads `eventStatus`.
        limit: () => ({
          // biome-ignore lint/suspicious/noThenProperty: thenable Drizzle chain mock
          then: (resolve: (rows: unknown[]) => unknown, reject?: (error: unknown) => unknown) =>
            Promise.resolve(calls.selectResults.shift() ?? []).then(resolve, reject),
          for: () => Promise.resolve(calls.eventStatus.shift() ?? []),
        }),
      };
      return chain;
    },
    update: (table: PgTable) => ({
      set: (values: Record<string, unknown>) => ({
        where: async () => {
          const name = getTableName(table);
          calls.order.push(`update:${name}`);
          calls.updates.push({ table: name, values });
        },
      }),
    }),
    insert: (table: PgTable) => ({
      values: () => ({
        onConflictDoUpdate: async () => {
          calls.order.push(`insert:${getTableName(table)}`);
        },
      }),
    }),
  };
  const releaseSeats = vi.fn(async () => {
    calls.order.push("releaseSeats");
    return { releasedSignupIds: [], promotedSignupIds: [] };
  });
  return { calls, tx, releaseSeats };
});

// The org KEY SHARE is pinned by participation/org-and-event-lock-order.integration.test.ts.
vi.mock("../participation/org-lock", () => ({ lockOrgKeyShare: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    transaction: async (callback: (t: typeof tx) => Promise<unknown>) => {
      const result = await callback(tx);
      calls.order.push("commit");
      return result;
    },
    insert: () => ({
      values: async (values: unknown) => {
        calls.audits.push(values);
      },
    }),
  },
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("./member-groups", () => ({ assertLeadsGroupContaining: vi.fn().mockResolvedValue("group-1") }));
vi.mock("../shifts/release-event-seats", () => ({ releaseEventShiftSeats: releaseSeats }));

import { updateGroupMemberProfile } from "./member-groups-edit";

const ORG = "11111111-1111-4111-8111-111111111111";
const MEMBER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const EVENT = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PARTICIPATION = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const BASE = { leaderProfileId: "leader-1", targetProfileId: MEMBER, orgId: ORG, scope: { eventId: EVENT } };
/** The event row writeParticipation holds FOR SHARE to refuse an archived event (playa-0i3qp.11.2.33). */
const PUBLISHED = [{ status: "published" }];

const participation = (over: Record<string, unknown> = {}) => [
  {
    id: PARTICIPATION,
    attendanceResponse: "attending",
    arrivalDate: "2026-08-20",
    departureDate: "2026-09-01",
    fieldsUpdatedAt: "2026-05-01T00:00:00.000Z",
    ...over,
  },
];

beforeEach(() => {
  calls.selectResults = [];
  calls.eventStatus = [PUBLISHED];
  calls.order = [];
  calls.updates = [];
  calls.audits = [];
  releaseSeats.mockClear();
});

describe("updateGroupMemberProfile — event path through the real writeParticipation", () => {
  it("writes the crew member's dates and releases their seats under the participation lock", async () => {
    // assertOrgEvent, the event's legacy-year mapping (none), the locked participation, then the
    // status check under that lock. The event's FOR SHARE status comes from `eventStatus`.
    calls.selectResults = [[{ id: EVENT }], [], participation(), [{ status: "confirmed" }]];

    await updateGroupMemberProfile({ ...BASE, fields: { phone: "555", arrivalDate: "2026-08-25" } });

    expect(calls.updates).toEqual([
      { table: "profiles", values: expect.objectContaining({ phone: "555" }) },
      { table: "event_participations", values: { arrivalDate: "2026-08-25" } },
    ]);
    expect(releaseSeats).toHaveBeenCalledExactlyOnceWith(tx, { orgId: ORG, eventId: EVENT, profileId: MEMBER });
    // Profile update first, release last inside the transaction: no deferSeatRelease is needed.
    expect(calls.order).toEqual(["update:profiles", "update:event_participations", "releaseSeats", "commit"]);
    expect(calls.audits).toHaveLength(1);
  });

  it("never writes the annual row for an event with no legacy-year mapping", async () => {
    calls.selectResults = [[{ id: EVENT }], [], participation(), [{ status: "confirmed" }]];

    await updateGroupMemberProfile({ ...BASE, fields: { departureDate: "2026-09-03" } });

    expect(calls.order).not.toContain("insert:member_camp_years");
    expect(calls.updates.map((u) => u.table)).toEqual(["event_participations"]);
  });

  it("rejects a target with no participation, releases nothing and never commits", async () => {
    // No participation row, then the target's name for the message.
    calls.selectResults = [[{ id: EVENT }], [], [], [{ name: "Jo Camper", firstName: "Jo", lastName: "Camper" }]];

    await expect(
      updateGroupMemberProfile({ ...BASE, fields: { phone: "555", arrivalDate: "2026-08-25" } }),
    ).rejects.toThrow("Jo Camper isn't registered for this event");

    expect(releaseSeats).not.toHaveBeenCalled();
    // The profile update ran inside the transaction, which then threw: a real one rolls it back.
    expect(calls.order).toEqual(["update:profiles"]);
    expect(calls.audits).toEqual([]);
  });

  it("rejects a crafted edit of a cancelled participation and never commits", async () => {
    // The row exists, so writeParticipation writes it and releases seats; the status check then
    // throws inside the transaction, so a real one rolls back the write and the release.
    calls.selectResults = [
      [{ id: EVENT }],
      [],
      participation(),
      [{ status: "cancelled" }],
      [{ name: "Jo Camper", firstName: "Jo", lastName: "Camper" }],
    ];

    await expect(updateGroupMemberProfile({ ...BASE, fields: { arrivalDate: "2026-08-25" } })).rejects.toThrow(
      "Jo Camper isn't registered for this event",
    );

    expect(calls.order).toEqual(["update:event_participations", "releaseSeats"]);
    expect(calls.order).not.toContain("commit");
    expect(calls.audits).toEqual([]);
  });

  it("refuses an archived event before any participation write and never commits", async () => {
    calls.eventStatus = [[{ status: "archived" }]];
    calls.selectResults = [[{ id: EVENT }], []];

    await expect(updateGroupMemberProfile({ ...BASE, fields: { arrivalDate: "2026-08-25" } })).rejects.toThrow(
      "This event is archived and read-only",
    );
    expect(calls.updates.map((u) => u.table)).not.toContain("event_participations");
    expect(releaseSeats).not.toHaveBeenCalled();
    expect(calls.order).not.toContain("commit");
  });

  it("rejects an arrival after the stored departure before any participation write", async () => {
    calls.selectResults = [[{ id: EVENT }], [], participation()];

    await expect(updateGroupMemberProfile({ ...BASE, fields: { arrivalDate: "2026-09-05" } })).rejects.toThrow(
      /Arrival date must be on or before departure date/,
    );
    expect(calls.updates).toEqual([]);
    expect(releaseSeats).not.toHaveBeenCalled();
  });
});
