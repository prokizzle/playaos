import type { DbSchema } from "@playa-os/db/client";
import { getTableName, type Table } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  logError: vi.fn(),
  inTx: false,
  syncCalledInTx: [] as boolean[],
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: m.logError }));
const releaseSeats = vi.hoisted(() => vi.fn());
vi.mock("../shifts/release-event-seats", () => ({ releaseEventShiftSeats: releaseSeats }));
// Spy on the real sync so the later-edit test exercises its writes against the fake tx.
vi.mock("./main-event-sync", async (original) => {
  const actual = await original<typeof import("./main-event-sync")>();
  return {
    lockAnnualYearRow: actual.lockAnnualYearRow,
    lockOrgKeyShare: vi.fn().mockResolvedValue(undefined),
    syncMainEventParticipation: vi.fn(async (...args: Parameters<typeof actual.syncMainEventParticipation>) => {
      m.syncCalledInTx.push(m.inTx);
      return actual.syncMainEventParticipation(...args);
    }),
  };
});

import { syncMainEventParticipation } from "./main-event-sync";
import { updateMemberFull } from "./update-full";

const ORG = "11111111-1111-4111-8111-111111111111";
const PROFILE = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const EVENT = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const PARTICIPATION = "pppppppp-pppp-4ppp-8ppp-pppppppppppp";
const OLD = "2030-01-01T00:00:00.000Z";
const NEW = "2030-06-01T00:00:00.000Z";

const state = {
  selects: [] as unknown[][],
  updates: [] as { table: string; set: Record<string, unknown> }[],
  inserts: [] as { table: string; values: Record<string, unknown>; set: Record<string, unknown> }[],
  locks: [] as string[],
};

const tx = {
  // lockMemberYear's pg_advisory_xact_lock.
  execute: async () => [],
  select: () => {
    const chain = {
      from: () => chain,
      where: () => chain,
      for: (mode: string) => {
        state.locks.push(mode);
        return chain;
      },
      limit: async () => state.selects.shift() ?? [],
    };
    return chain;
  },
  update: (table: Table) => ({
    set: (set: Record<string, unknown>) => ({
      where: async () => {
        state.updates.push({ table: getTableName(table), set });
      },
    }),
  }),
  insert: (table: Table) => ({
    values: (values: Record<string, unknown>) => ({
      onConflictDoUpdate: async ({ set }: { set: Record<string, unknown> }) => {
        state.inserts.push({ table: getTableName(table), values, set });
      },
    }),
  }),
};

const transaction = vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => {
  m.inTx = true;
  try {
    return await fn(tx);
  } finally {
    m.inTx = false;
  }
});
const db = { transaction } as unknown as PostgresJsDatabase<DbSchema>;

const sync = vi.mocked(syncMainEventParticipation);
const beforeRow = {
  attendanceResponse: "attending",
  arrivalDate: "2030-08-20",
  departureDate: "2030-09-01",
  wantsBikeRental: false,
  bikeTypePreference: null,
  updatedAt: OLD,
};
// The configured active camp year, read on the injected transaction.
const ACTIVE = [{ year: 2030 }];
const run = (campYearFields?: Parameters<typeof updateMemberFull>[0]["campYearFields"]) =>
  updateMemberFull({ db, orgId: ORG, profileId: PROFILE, profileData: { firstName: "Ada" }, campYearFields });

beforeEach(() => {
  state.selects = [];
  state.updates = [];
  state.inserts = [];
  state.locks = [];
  m.syncCalledInTx = [];
  m.logError.mockReset();
  sync.mockClear();
  transaction.mockClear();
});

describe("updateMemberFull camp-year writes (playa-0i3qp.25)", () => {
  it("targets the configured active camp year and syncs inside the transaction", async () => {
    // profile exists, pre-edit year row, then no main event: the sync no-ops.
    state.selects = [ACTIVE, [{ id: PROFILE }], [beforeRow], []];

    const result = await run({ arrivalDate: "2030-08-24", wantsBikeRental: true, bikeTypePreference: "pedal" });

    expect(result).toEqual({ ok: true, value: { profileId: PROFILE } });
    expect(sync).toHaveBeenCalledTimes(1);
    expect(sync).toHaveBeenCalledWith(
      tx,
      ORG,
      PROFILE,
      2030,
      { arrivalDate: "2030-08-24", wantsBikeRental: true, bikeTypePreference: "pedal" },
      beforeRow,
      { arrivalDate: "2030-08-24", wantsBikeRental: true, bikeTypePreference: "pedal" },
    );
    expect(m.syncCalledInTx).toEqual([true]);
    expect(state.updates.map((u) => u.table)).toEqual(["profiles", "member_camp_years"]);
  });

  it("locks the annual row while reading its pre-edit snapshot", async () => {
    state.selects = [ACTIVE, [{ id: PROFILE }], [beforeRow], []];

    await run({ arrivalDate: "2030-08-24" });

    expect(state.locks[0]).toBe("update");
  });

  it("passes only main-event fields to the sync while the annual row gets every field", async () => {
    state.selects = [ACTIVE, [{ id: PROFILE }], [beforeRow], []];
    const fields = { departureDate: "2030-09-02", arrivalTime: "10:00", isBuildWeek: true, transportMode: "car" };

    await run(fields);

    expect(sync.mock.calls[0]?.[4]).toEqual({ departureDate: "2030-09-02" });
    expect(state.updates[1]).toEqual({ table: "member_camp_years", set: fields });
  });

  it("writes annual-only fields without syncing the main event", async () => {
    state.selects = [ACTIVE, [{ id: PROFILE }], [beforeRow]];
    const fields = { arrivalTime: "10:00", isBuildWeek: true };

    await run(fields);

    expect(sync).not.toHaveBeenCalled();
    expect(state.updates[1]).toEqual({ table: "member_camp_years", set: fields });
  });

  it("writes a newer admin answer over an older one on the main-event participation", async () => {
    state.selects = [
      ACTIVE,
      [{ id: PROFILE }],
      [beforeRow],
      [{ eventId: EVENT }],
      [{ status: "published" }],
      [
        {
          id: PARTICIPATION,
          attendanceResponse: "attending",
          arrivalDate: "2030-08-20",
          departureDate: "2030-09-01",
          fieldsUpdatedAt: NEW,
        },
      ],
      [{ wantsBikeRental: false, updatedAt: NEW }],
    ];

    await run({ arrivalDate: "2030-08-26", wantsBikeRental: true, bikeTypePreference: "ebike" });

    const eventUpdate = state.updates.find((u) => u.table === "event_participations");
    expect(eventUpdate?.set).toEqual({ arrivalDate: "2030-08-26" });
    const details = state.inserts.filter((i) => i.table === "camp_participation_details");
    expect(details).toHaveLength(1);
    expect(details[0]?.set).toEqual({ wantsBikeRental: true, bikeTypePreference: "ebike" });
    // The shared mirror then reconciles the annual row with the event's values under the patch.
    const annual = state.inserts.filter((i) => i.table === "member_camp_years");
    expect(annual).toHaveLength(1);
    expect(annual[0]?.set).toMatchObject({
      arrivalDate: "2030-08-26",
      wantsBikeRental: true,
      bikeTypePreference: "ebike",
    });
  });

  // Copilot #4489974013: the submitted annual patch, annual-only fields included, wins in the final
  // reconcile, so the event's older transport answer never replaces the one the admin just saved.
  it("stores the submitted transport mode after reconciling a mixed edit", async () => {
    state.selects = [
      ACTIVE,
      [{ id: PROFILE }],
      [beforeRow],
      [{ eventId: EVENT }],
      [{ status: "published" }],
      [
        {
          id: PARTICIPATION,
          attendanceResponse: "attending",
          arrivalDate: null,
          departureDate: null,
          fieldsUpdatedAt: NEW,
        },
      ],
      [{ transportMode: "car", updatedAt: NEW }],
    ];

    await run({ arrivalDate: "2030-08-26", transportMode: "burner_bus" });

    const annual = state.inserts.filter((i) => i.table === "member_camp_years");
    expect(annual).toHaveLength(1);
    expect(annual[0]?.set).toMatchObject({ arrivalDate: "2030-08-26", transportMode: "burner_bus" });
  });

  it("fails with validation and writes nothing when no camp year is active", async () => {
    state.selects = [[]];

    const result = await run({ arrivalDate: "2030-08-24" });

    expect(result).toEqual({ ok: false, code: "validation", error: "No active camp year is configured" });
    // The year is resolved inside the transaction, on the injected client, before any write.
    expect(transaction).toHaveBeenCalledOnce();
    expect(state.updates).toEqual([]);
    expect(sync).not.toHaveBeenCalled();
  });

  it("skips the year lookup and sync when no camp-year fields are sent", async () => {
    state.selects = [[{ id: PROFILE }]];

    const result = await run({});

    expect(result.ok).toBe(true);
    expect(state.selects).toEqual([]);
    expect(sync).not.toHaveBeenCalled();
    expect(state.updates.map((u) => u.table)).toEqual(["profiles"]);
  });

  it("leaves the main event alone when the member has no annual row for the year", async () => {
    state.selects = [ACTIVE, [{ id: PROFILE }], []];

    const result = await run({ arrivalDate: "2030-08-24" });

    expect(result.ok).toBe(true);
    expect(sync).not.toHaveBeenCalled();
    expect(state.updates.map((u) => u.table)).toEqual(["profiles"]);
  });

  it("returns not_found without writing when the profile is not in the org", async () => {
    state.selects = [ACTIVE, []];

    const result = await run({ arrivalDate: "2030-08-24" });

    expect(result).toEqual({ ok: false, code: "not_found", error: "Profile not found" });
    expect(state.updates).toEqual([]);
    expect(sync).not.toHaveBeenCalled();
  });

  it("returns internal when the sync throws, so the transaction rolls back", async () => {
    state.selects = [ACTIVE, [{ id: PROFILE }], [beforeRow]];
    sync.mockRejectedValueOnce(new Error("boom"));

    const result = await run({ arrivalDate: "2030-08-24" });

    expect(result).toEqual({ ok: false, code: "internal", error: "Failed to update member" });
    expect(m.logError).toHaveBeenCalledOnce();
  });
});
