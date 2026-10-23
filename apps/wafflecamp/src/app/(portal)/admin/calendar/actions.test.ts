import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createCampEvent: vi.fn(),
  createClient: vi.fn(),
  createServiceClient: vi.fn(),
  getValidGoogleAccessToken: vi.fn(),
  invalidateAdminCalendar: vi.fn(),
  requireAuth: vi.fn(),
}));

vi.mock("@/lib/cache", () => ({
  invalidate: { adminCalendar: (...args: unknown[]) => mocks.invalidateAdminCalendar(...args) },
}));

vi.mock("@/lib/errors/handler", () => ({
  withErrorHandling: async (fn: () => Promise<unknown>) => ({ success: true, data: await fn() }),
}));

vi.mock("@/lib/errors/helpers", () => ({
  requireAuth: (...args: unknown[]) => mocks.requireAuth(...args),
}));

vi.mock("@/lib/google/calendar", () => ({
  createCampEvent: (...args: unknown[]) => mocks.createCampEvent(...args),
  listCalendars: vi.fn(),
  listEvents: vi.fn(),
  cancelCalendarEvent: vi.fn(),
}));

vi.mock("@/lib/google/tokens", () => ({
  getValidGoogleAccessToken: (...args: unknown[]) => mocks.getValidGoogleAccessToken(...args),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: (...args: unknown[]) => mocks.createClient(...args),
  createServiceClient: (...args: unknown[]) => mocks.createServiceClient(...args),
}));

import { syncBirthdays, syncTravelDates } from "./actions";

interface QueryResult {
  data?: unknown;
  error?: null;
}

function createQuery(result: QueryResult) {
  const query = {
    eq: vi.fn(() => query),
    in: vi.fn(() => query),
    not: vi.fn(() => query),
    select: vi.fn(() => query),
  };
  // biome-ignore lint/suspicious/noThenProperty: intentional — the supabase query chain mock must be awaitable.
  Object.defineProperty(query, "then", {
    value: <TResult1 = QueryResult, TResult2 = never>(
      onfulfilled?: ((value: QueryResult) => TResult1 | PromiseLike<TResult1>) | null,
      onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
    ) => Promise.resolve(result).then(onfulfilled, onrejected),
  });
  return query;
}

function localYMD(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function eventArgAt(index: number) {
  return mocks.createCampEvent.mock.calls[index]?.[2] as { summary: string; start: Date; end: Date; allDay?: boolean };
}

const ORIGINAL_TZ = process.env.TZ;

describe("admin calendar sync actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireAuth.mockResolvedValue({ id: "admin-1" });
    mocks.createServiceClient.mockReturnValue({});
    mocks.getValidGoogleAccessToken.mockResolvedValue("token-1");
    mocks.createCampEvent.mockResolvedValue({ eventId: "evt-1" });
  });

  afterAll(() => {
    process.env.TZ = ORIGINAL_TZ;
  });

  describe("syncBirthdays", () => {
    beforeEach(() => {
      mocks.createClient.mockResolvedValue({
        from: vi.fn(() =>
          createQuery({
            data: [
              {
                first_name: "Ada",
                last_name: "Member",
                name: "Ada Member",
                birthday: "1990-06-15",
              },
            ],
          }),
        ),
      });
    });

    it("lands on the stated day west of UTC, not the day before", async () => {
      process.env.TZ = "America/Los_Angeles";
      try {
        expect(new Date("1990-06-15").getDate(), "TZ change did not take effect").toBe(14);
        const year = new Date().getFullYear();
        await syncBirthdays("cal-1");

        expect(localYMD(eventArgAt(0).start)).toBe(`${year}-06-15`);
      } finally {
        process.env.TZ = ORIGINAL_TZ;
      }
    });
  });

  describe("syncTravelDates", () => {
    beforeEach(() => {
      let profilesQueried = false;
      mocks.createClient.mockResolvedValue({
        from: vi.fn((table: string) => {
          if (table === "member_camp_years") {
            return createQuery({
              data: [{ user_id: "member-1", arrival_date: "2026-08-20", departure_date: "2026-09-01" }],
            });
          }
          if (table === "profiles" && !profilesQueried) {
            profilesQueried = true;
            return createQuery({
              data: [{ id: "member-1", first_name: "Ada", last_name: "Member", name: "Ada Member" }],
            });
          }
          throw new Error(`Unexpected table ${table}`);
        }),
      });
    });

    it("lands on the stated days west of UTC, not the days before", async () => {
      process.env.TZ = "America/Los_Angeles";
      try {
        expect(new Date("1990-06-15").getDate(), "TZ change did not take effect").toBe(14);
        await syncTravelDates("cal-1");

        expect(localYMD(eventArgAt(0).start)).toBe("2026-08-20");
        expect(localYMD(eventArgAt(1).start)).toBe("2026-09-01");
      } finally {
        process.env.TZ = ORIGINAL_TZ;
      }
    });
  });
});
