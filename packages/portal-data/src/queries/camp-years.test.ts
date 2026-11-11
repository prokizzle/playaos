import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockFindFirst, mockFindMany, mockSelect, mockInsertValues, mockLogError } = vi.hoisted(() => ({
  mockFindFirst: vi.fn(),
  mockFindMany: vi.fn(),
  mockSelect: vi.fn(),
  mockInsertValues: vi.fn(),
  mockLogError: vi.fn(),
}));

const lockMemberYear = vi.hoisted(() => vi.fn());
vi.mock("../participation/mirror", () => ({ lockMemberYear }));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: mockLogError,
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      memberCampYears: {
        findFirst: mockFindFirst,
        findMany: mockFindMany,
      },
    },
    select: mockSelect,
    insert: () => ({
      values: (vals: unknown) => {
        mockInsertValues(vals);
        return {
          onConflictDoUpdate: () => Promise.resolve(undefined),
        };
      },
    }),
  },
}));

import {
  buildCampYearMap,
  getCampYear,
  getCampYearsForUsers,
  getYearsAttended,
  isAttending,
  setAttendedYears,
  upsertCampYear,
} from "./camp-years";

describe("camp-years queries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("getCampYearsForUsers returns [] when userIds empty", async () => {
    await expect(getCampYearsForUsers([], 2026, "org-1")).resolves.toEqual([]);
  });

  it("getCampYearsForUsers selects scoped rows", async () => {
    const rows = [{ userId: "u1", arrivalDate: null, departureDate: null }];
    mockSelect.mockReturnValue({
      from: () => ({
        where: () => Promise.resolve(rows),
      }),
    });
    await expect(getCampYearsForUsers(["u1"], 2026, "org-1")).resolves.toEqual(rows);
  });

  it("buildCampYearMap maps snake_case keys", () => {
    const m = buildCampYearMap([{ userId: "a", arrivalDate: "2026-08-01", departureDate: null }]);
    expect(m.get("a")).toEqual({ arrival_date: "2026-08-01", departure_date: null });
  });

  it("upsertCampYear inserts with conflict update", async () => {
    await upsertCampYear("u1", 2026, "org-1", { attendanceResponse: "attending" });
    expect(mockInsertValues).toHaveBeenCalled();
  });

  it("upsertCampYear refuses a non-ISO date before writing, for callers that bypass the writer", async () => {
    // playa-0i3qp.11.2.36: Postgres would store "2026-9-30", and member_camp_years has no date check.
    await expect(upsertCampYear("u1", 2026, "org-1", { departureDate: "2026-9-30" })).rejects.toMatchObject({
      code: "VALIDATION",
      fields: { departureDate: "Must be a date (YYYY-MM-DD)" },
    });
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("getCampYear uses findFirst", async () => {
    mockFindFirst.mockResolvedValue({ userId: "u1", year: 2026 });
    await expect(getCampYear("u1", 2026, "org-1")).resolves.toEqual({ userId: "u1", year: 2026 });
  });

  it("getYearsAttended returns sorted years", async () => {
    mockFindMany.mockResolvedValue([{ year: 2024 }, { year: 2026 }]);
    await expect(getYearsAttended("u1", "org-1")).resolves.toEqual([2024, 2026]);
  });

  it("getYearsAttended returns [] and logs on error", async () => {
    mockFindMany.mockRejectedValue(new Error("db down"));
    await expect(getYearsAttended("u1", "org-1")).resolves.toEqual([]);
    expect(mockLogError).toHaveBeenCalled();
  });

  it("isAttending is true only when response is attending", async () => {
    mockFindFirst.mockResolvedValueOnce({ attendanceResponse: "attending" });
    await expect(isAttending("u1", 2026, "org-1")).resolves.toBe(true);

    mockFindFirst.mockResolvedValueOnce({ attendanceResponse: "maybe" });
    await expect(isAttending("u1", 2026, "org-1")).resolves.toBe(false);

    mockFindFirst.mockResolvedValueOnce(undefined);
    await expect(isAttending("u1", 2026, "org-1")).resolves.toBe(false);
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
    expect(updates).toEqual([{ attendanceResponse: "not_attending", updatedAt: expect.any(String) }]);
    expect(inserts).toEqual([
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
