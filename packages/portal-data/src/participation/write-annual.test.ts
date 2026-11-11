import { beforeEach, describe, expect, it, vi } from "vitest";

const lockMemberYear = vi.hoisted(() => vi.fn());
vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("./mirror", async (original) => ({ ...(await original<typeof import("./mirror")>()), lockMemberYear }));

const { setAttendedYears, writeAnnualMirror } = await import("./write");

describe("writeAnnualMirror (playa-0i3qp.11.5.9)", () => {
  function insertTx() {
    const inserts: Record<string, unknown>[] = [];
    const sets: Record<string, unknown>[] = [];
    const order: string[] = [];
    const tx = {
      // flagLegacyMirrorWrite: set_config('playaos.legacy_mirror', 'on', true).
      execute: async () => {
        order.push("flag");
        return [];
      },
      insert: () => ({
        values: (values: Record<string, unknown>) => ({
          onConflictDoUpdate: async ({ set }: { set: Record<string, unknown> }) => {
            order.push("upsert");
            inserts.push(values);
            sets.push(set);
          },
        }),
      }),
    };
    return { tx, inserts, sets, order };
  }

  it("upserts the member's annual row for the year with the fields and a fresh updatedAt", async () => {
    const { tx, inserts, sets, order } = insertTx();
    await writeAnnualMirror(
      tx as never,
      { orgId: "org-1", profileId: "u1", year: 2026 },
      {
        attendanceResponse: "attending",
      },
    );
    expect(inserts).toEqual([
      { userId: "u1", year: 2026, orgId: "org-1", attendanceResponse: "attending", updatedAt: expect.any(String) },
    ]);
    expect(sets).toEqual([{ attendanceResponse: "attending", updatedAt: expect.any(String) }]);
    // playa-0i3qp.11.5.10: the legacy annual write guard sees a flagged transaction.
    expect(order).toEqual(["flag", "upsert"]);
  });

  it("refuses a non-ISO date before writing", async () => {
    // playa-0i3qp.11.2.36: Postgres would store "2026-9-30", and member_camp_years has no date check.
    const { tx, inserts } = insertTx();
    await expect(
      writeAnnualMirror(tx as never, { orgId: "org-1", profileId: "u1", year: 2026 }, { departureDate: "2026-9-30" }),
    ).rejects.toMatchObject({ code: "VALIDATION", fields: { departureDate: "Must be a date (YYYY-MM-DD)" } });
    expect(inserts).toEqual([]);
  });
});

describe("setAttendedYears (playa-0i3qp.11.5.4)", () => {
  const target = { orgId: "org-1", profileId: "member-1" };
  function historyTx(rows: { year: number; attendanceResponse: string | null }[], ownedYears: number[] = []) {
    const calls: string[] = [];
    const updates: Record<string, unknown>[] = [];
    const inserts: Record<string, unknown>[] = [];
    const tx = {
      // eventOwnedYears: postgres-js returns rows as a plain array.
      execute: async () => ownedYears.map((year) => ({ year })),
      select: () => ({
        from: () => ({
          where: () => ({
            // biome-ignore lint/suspicious/noThenProperty: mimics Drizzle's awaitable query builder
            then: (resolve: (value: unknown) => unknown) => {
              calls.push(`read after ${lockMemberYear.mock.calls.length} locks`);
              return Promise.resolve(rows).then(resolve);
            },
            for: (mode: string) => {
              calls.push(`read ${mode} after ${lockMemberYear.mock.calls.length} locks`);
              return Promise.resolve(rows);
            },
          }),
        }),
      }),
      update: () => ({
        set: (set: Record<string, unknown>) => ({
          where: async () => {
            updates.push(set);
          },
        }),
      }),
      insert: () => ({
        values: (values: Record<string, unknown>) => ({
          onConflictDoUpdate: async () => {
            inserts.push(values);
          },
        }),
      }),
    };
    return { tx, calls, updates, inserts };
  }
  beforeEach(() => lockMemberYear.mockReset());

  it("locks every touched year ascending before reading the rows FOR UPDATE", async () => {
    const { tx, calls } = historyTx([{ year: 2024, attendanceResponse: "attending" }]);
    await setAttendedYears(tx as never, target, [2025, 2022], 2026);
    expect(lockMemberYear.mock.calls.map(([, key]) => key)).toEqual(
      [2022, 2024, 2025].map((year) => ({ ...target, year })),
    );
    expect(calls).toEqual(["read after 0 locks", "read update after 3 locks"]);
  });

  it("writes only real changes: an un-ticked attended year and a newly ticked one", async () => {
    const { tx, updates, inserts } = historyTx([
      { year: 2023, attendanceResponse: "attending" },
      { year: 2024, attendanceResponse: "attending" },
      { year: 2025, attendanceResponse: "undecided" },
    ]);
    await setAttendedYears(tx as never, target, [2024, 2025], 2026);
    // Both changes go through writeAnnualMirror (playa-0i3qp.11.5.10): the un-tick first, then the tick.
    expect(updates).toEqual([]);
    expect(inserts).toEqual([
      expect.objectContaining({ userId: "member-1", year: 2023, orgId: "org-1", attendanceResponse: "not_attending" }),
      expect.objectContaining({ userId: "member-1", year: 2025, orgId: "org-1", attendanceResponse: "attending" }),
    ]);
  });

  it("never writes a year an event owns: un-ticking or ticking it touches no annual row", async () => {
    const { tx, updates, inserts } = historyTx(
      [
        { year: 2024, attendanceResponse: "attending" },
        { year: 2026, attendanceResponse: "attending" },
      ],
      [2026, 2025],
    );
    // 2026 is un-ticked and 2025 ticked, both event-owned; 2024 stays as it was.
    await setAttendedYears(tx as never, target, [2024, 2025], 2026);
    expect(lockMemberYear.mock.calls.map(([, key]) => key.year)).toEqual([2024]);
    expect(updates).toEqual([]);
    expect(inserts).toEqual([]);
  });

  it("writes nothing and takes no lock when every touched year is event-owned", async () => {
    const { tx, calls, updates, inserts } = historyTx([{ year: 2026, attendanceResponse: "attending" }], [2026]);
    await setAttendedYears(tx as never, target, [], 2026);
    expect(lockMemberYear).not.toHaveBeenCalled();
    expect(calls).toEqual(["read after 0 locks"]);
    expect(updates).toEqual([]);
    expect(inserts).toEqual([]);
  });

  it("writes nothing when the history is unchanged", async () => {
    const { tx, updates, inserts } = historyTx([{ year: 2024, attendanceResponse: "attending" }]);
    await setAttendedYears(tx as never, target, [2024], 2026);
    expect(updates).toEqual([]);
    expect(inserts).toEqual([]);
  });
});
