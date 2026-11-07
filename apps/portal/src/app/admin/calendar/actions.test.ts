import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Six actions writing into an admin's own Google Calendar, all at 0% coverage.
 *
 * The two sync actions read the member roster, so the org filter is a disclosure
 * boundary: without it they publish another camp's members — their names, their
 * birthdays, when they arrive and leave — into this admin's calendar.
 *
 * The rest is date handling, which is where this file's real bug was. Date-only columns
 * ("YYYY-MM-DD") parse as UTC midnight, while createCampEvent formats all-day events with
 * *local* Y/M/D — deliberately, because Google wants the calendar's local date. Reading a
 * UTC-parsed value with local accessors puts every birthday and travel event one day early
 * anywhere west of Greenwich. Production runs UTC so it was latent there, which is why it
 * survived; it is wrong on any developer machine in the Americas.
 *
 * The timezone tests below run under America/Los_Angeles for that reason, and fail against
 * the previous implementation.
 */

interface Condition {
  type: string;
  left?: unknown;
  right?: unknown;
  values?: unknown[];
  conditions?: Condition[];
}

const h = vi.hoisted(() => {
  const state = {
    campYears: [] as unknown[],
    eventRows: [] as unknown[],
    members: [] as unknown[],
    queries: [] as { table: string; where: unknown }[],
  };
  return {
    state,
    mockRequireAdminContext: vi.fn(),
    mockGetToken: vi.fn(),
    mockResolveScope: vi.fn(),
    mockListCalendars: vi.fn(),
    mockListEvents: vi.fn(),
    mockCreateCampEvent: vi.fn(),
    mockCancelEvent: vi.fn(),
    mockInvalidate: vi.fn(),
  };
});

const schema = vi.hoisted(
  () =>
    new Proxy({} as Record<string, unknown>, {
      get: (target, prop: string | symbol) => {
        if (typeof prop !== "string" || prop === "__esModule") return undefined;
        if (!target[prop]) {
          target[prop] = new Proxy(
            { __table: prop },
            { get: (_t, col: string | symbol) => (col === "__table" ? prop : `${prop}.${String(col)}`) },
          );
        }
        return target[prop];
      },
      has: () => true,
    }),
);

vi.mock("@playa-os/db/schema", () => schema);

vi.mock("drizzle-orm", () => ({
  and: (...conditions: Condition[]): Condition => ({ type: "and", conditions }),
  or: (...conditions: Condition[]): Condition => ({ type: "or", conditions }),
  eq: (left: unknown, right: unknown): Condition => ({ type: "eq", left, right }),
  inArray: (left: unknown, values: unknown[]): Condition => ({ type: "inArray", left, values }),
  isNotNull: (left: unknown): Condition => ({ type: "isNotNull", left }),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => ({
      from: (table: { __table: string }) => ({
        where: async (where: unknown) => {
          h.state.queries.push({ table: table.__table, where });
          return h.state.eventRows;
        },
      }),
    }),
    query: {
      memberCampYears: {
        findMany: async (args: { where: unknown }) => {
          h.state.queries.push({ table: "memberCampYears", where: args.where });
          return h.state.campYears;
        },
      },
      profiles: {
        findMany: async (args: { where: unknown }) => {
          h.state.queries.push({ table: "profiles", where: args.where });
          return h.state.members;
        },
      },
    },
  },
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: h.mockRequireAdminContext }));
vi.mock("@playa-os/portal-data/google/tokens", () => ({ getValidGoogleAccessToken: h.mockGetToken }));
vi.mock("@/lib/request-event-scope", () => ({ resolveRenderedEventScope: h.mockResolveScope }));
vi.mock("@/lib/active-event-participants", () => ({
  activeParticipationCondition: () => ({ type: "activeParticipation" }),
}));

vi.mock("@playa-os/portal-data/google/calendar", () => ({
  listCalendars: h.mockListCalendars,
  listEvents: h.mockListEvents,
  createCampEvent: h.mockCreateCampEvent,
  cancelCalendarEvent: h.mockCancelEvent,
}));

vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: { adminCalendar: h.mockInvalidate } }));

vi.mock("@playa-os/portal-infra/errors/handler", () => ({
  withErrorHandling: async (fn: () => Promise<unknown>) => {
    try {
      return { success: true, data: await fn() };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  },
}));

import { createEvent, deleteEvent, getCalendarEvents, getCalendars, syncBirthdays, syncTravelDates } from "./actions";

/** Every bound value in a condition tree, so scoping can be asserted. */
function boundValues(condition: unknown, out: unknown[] = []): unknown[] {
  const c = condition as Condition | undefined;
  if (!c || typeof c !== "object") return out;
  if (c.type === "and" || c.type === "or") for (const sub of c.conditions ?? []) boundValues(sub, out);
  else if (c.type === "eq") out.push(c.right);
  else if (c.type === "inArray") out.push(...(c.values ?? []));
  return out;
}

/** Columns named by isNotNull() in a condition tree, so a narrowed filter is detectable. */
function notNullColumns(condition: unknown, out: unknown[] = []): unknown[] {
  const c = condition as Condition | undefined;
  if (!c || typeof c !== "object") return out;
  if (c.type === "and" || c.type === "or") for (const sub of c.conditions ?? []) notNullColumns(sub, out);
  else if (c.type === "isNotNull") out.push(c.left);
  return out;
}

function whereFor(table: string): unknown[] {
  return boundValues(h.state.queries.find((q) => q.table === table)?.where);
}

/** Local Y-M-D, which is what createCampEvent formats all-day events with. */
function localYMD(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function eventArgAt(index: number) {
  return h.mockCreateCampEvent.mock.calls[index]?.[2] as { summary: string; start: Date; end: Date; allDay?: boolean };
}

const ORIGINAL_TZ = process.env.TZ;
const TOKEN = "annual:2026";

describe("admin calendar actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.state.queries.length = 0;
    h.state.campYears = [{ userId: "member-1", arrivalDate: "2026-08-20", departureDate: "2026-09-01" }];
    h.state.members = [{ id: "member-1", firstName: "Ada", lastName: "Member", name: "Ada Member", birthday: null }];
    h.mockRequireAdminContext.mockResolvedValue({
      orgId: "org-1",
      userId: "admin-1",
      profileId: "admin-1",
      role: "admin",
    });
    h.mockGetToken.mockResolvedValue("token-1");
    h.mockResolveScope.mockResolvedValue({ kind: "annual", year: 2026 });
    h.state.eventRows = [];
    h.mockCreateCampEvent.mockResolvedValue({ googleEventId: "evt-1" });
    h.mockListCalendars.mockResolvedValue([{ id: "cal-1" }]);
    h.mockListEvents.mockResolvedValue([]);
  });

  afterAll(() => {
    process.env.TZ = ORIGINAL_TZ;
  });

  describe("read actions", () => {
    it("requires an admin before reading calendars", async () => {
      h.mockRequireAdminContext.mockRejectedValue(new Error("Forbidden"));

      const result = await getCalendars();

      expect(result.success).toBe(false);
      expect(h.mockGetToken).not.toHaveBeenCalled();
    });

    it("defaults the event window to the next 30 days", async () => {
      await getCalendarEvents("cal-1");

      const [, , timeMin, timeMax] = h.mockListEvents.mock.calls[0] ?? [];
      const days = Math.round(((timeMax as Date).getTime() - (timeMin as Date).getTime()) / 86_400_000);
      expect(days).toBe(30);
    });

    it("uses the supplied window when given one", async () => {
      await getCalendarEvents("cal-1", "2026-08-01", "2026-08-10");

      const [, , timeMin, timeMax] = h.mockListEvents.mock.calls[0] ?? [];
      expect((timeMin as Date).toISOString()).toContain("2026-08-01");
      expect((timeMax as Date).toISOString()).toContain("2026-08-10");
    });
  });

  describe("createEvent and deleteEvent", () => {
    it("passes the event through to Google and invalidates the cache", async () => {
      const result = await createEvent("cal-1", {
        summary: "Kitchen build",
        startDate: "2026-08-20T09:00:00Z",
        endDate: "2026-08-20T17:00:00Z",
      });

      expect(result.success).toBe(true);
      expect(eventArgAt(0)).toMatchObject({ summary: "Kitchen build" });
      expect(h.mockInvalidate).toHaveBeenCalled();
    });

    it("does not invalidate the cache when the create fails", async () => {
      h.mockCreateCampEvent.mockRejectedValue(new Error("calendar 500"));

      const result = await createEvent("cal-1", {
        summary: "Kitchen build",
        startDate: "2026-08-20T09:00:00Z",
        endDate: "2026-08-20T17:00:00Z",
      });

      expect(result.success).toBe(false);
      expect(h.mockInvalidate).not.toHaveBeenCalled();
    });

    it("requires an admin before cancelling an event", async () => {
      h.mockRequireAdminContext.mockRejectedValue(new Error("Forbidden"));

      const result = await deleteEvent("cal-1", "evt-1");

      expect(result.success).toBe(false);
      expect(h.mockCancelEvent).not.toHaveBeenCalled();
    });

    it("cancels the event on the given calendar", async () => {
      await deleteEvent("cal-1", "evt-1");

      expect(h.mockCancelEvent).toHaveBeenCalledWith("token-1", "cal-1", "evt-1");
    });
  });

  describe("syncBirthdays", () => {
    beforeEach(() => {
      h.state.members = [
        { id: "member-1", firstName: "Ada", lastName: "Member", name: "Ada Member", birthday: "1990-06-15" },
      ];
    });

    it("scopes both reads to the caller's org", async () => {
      await syncBirthdays("cal-1", TOKEN);

      // Without this the sync publishes another camp's members and their birthdays.
      expect(whereFor("memberCampYears")).toContain("org-1");
      expect(whereFor("profiles")).toContain("org-1");
    });

    it("refuses when the rendered scope is no longer valid", async () => {
      h.mockResolveScope.mockRejectedValue(new Error("Event scope is no longer current"));

      const result = await syncBirthdays("cal-1", TOKEN);

      expect(result.success).toBe(false);
      if (!result.success) expect(result.error).toBe("Event scope is no longer current");
      expect(h.mockCreateCampEvent).not.toHaveBeenCalled();
    });

    it("re-authorizes the token the page rendered", async () => {
      await syncBirthdays("cal-1", TOKEN);

      expect(h.mockResolveScope).toHaveBeenCalledWith(
        { orgId: "org-1", profileId: "admin-1", role: "admin" },
        TOKEN,
        "manage",
        { access: "read" },
      );
    });

    it.each([
      ["syncBirthdays", syncBirthdays],
      ["syncTravelDates", syncTravelDates],
    ] as const)(
      "%s re-authorizes a delegated admin admitted by requireAdminContext as an organizer",
      async (_name, sync) => {
        h.mockRequireAdminContext.mockResolvedValue({
          orgId: "org-1",
          userId: "admin-1",
          profileId: "admin-1",
          role: "member",
        });

        await sync("cal-1", TOKEN);

        expect(h.mockResolveScope).toHaveBeenCalledWith(
          { orgId: "org-1", profileId: "admin-1", role: "admin" },
          TOKEN,
          "manage",
          { access: "read" },
        );
      },
    );

    it.each([
      ["syncBirthdays", syncBirthdays],
      ["syncTravelDates", syncTravelDates],
    ] as const)("%s denies a plain member at the gate, before resolving the scope", async (_name, sync) => {
      h.mockRequireAdminContext.mockRejectedValue(new Error("Forbidden"));

      const result = await sync("cal-1", TOKEN);

      expect(result.success).toBe(false);
      expect(h.mockResolveScope).not.toHaveBeenCalled();
      expect(h.mockCreateCampEvent).not.toHaveBeenCalled();
    });

    it.each([
      ["syncBirthdays", syncBirthdays],
      ["syncTravelDates", syncTravelDates],
    ] as const)("%s still syncs an archived event: it resolves with read access", async (_name, sync) => {
      const archived = { kind: "event", event: { id: "event-old", status: "archived" }, year: 2025 };
      // Mirrors resolveRenderedEventScope (ADR-132): an archived event resolves only for access "read".
      h.mockResolveScope.mockImplementation(
        async (_actor: unknown, _token: unknown, _op: unknown, options?: { access?: string }) => {
          if (options?.access === "read") return archived;
          throw new Error("This event is archived and read-only");
        },
      );
      h.state.eventRows = [{ userId: "member-1", arrivalDate: "2025-08-20", departureDate: "2025-09-01" }];

      const result = await sync("cal-1", "event-old");

      expect(result.success).toBe(true);
    });

    it("for an event, pushes only that event's active participants, in its year", async () => {
      h.mockResolveScope.mockResolvedValue({ kind: "event", event: { id: "event-a" }, year: 2027 });
      h.state.eventRows = [{ userId: "member-1", arrivalDate: null, departureDate: null }];

      await syncBirthdays("cal-1", "event-a");

      const query = h.state.queries.find((q) => q.table === "eventParticipations");
      expect(boundValues(query?.where)).toEqual(["org-1", "event-a"]);
      expect(JSON.stringify(query?.where)).toContain("activeParticipation");
      // Never the annual roster: that would include other same-year events' people.
      expect(h.state.queries.some((q) => q.table === "memberCampYears")).toBe(false);
      expect(whereFor("profiles")).toEqual(["org-1", "member-1"]);
      expect(eventArgAt(0).start.getFullYear()).toBe(2027);
    });

    it("skips the profile read entirely when nobody is attending", async () => {
      h.state.campYears = [];

      const result = await syncBirthdays("cal-1", TOKEN);

      // `inArray(profiles.id, [])` is not a dependable empty match.
      expect(h.state.queries.some((q) => q.table === "profiles")).toBe(false);
      expect(result.success).toBe(true);
      if (result.success) expect(result.data).toEqual({ created: 0 });
    });

    it("creates the birthday in the camp's year, not the year of birth", async () => {
      await syncBirthdays("cal-1", TOKEN);

      expect(eventArgAt(0).start.getFullYear()).toBe(2026);
    });

    it("creates an all-day event named for the member", async () => {
      const result = await syncBirthdays("cal-1", TOKEN);

      expect(eventArgAt(0)).toMatchObject({ summary: "🎂 Ada Member's Birthday", allDay: true });
      expect(result.success).toBe(true);
      if (result.success) expect(result.data).toEqual({ created: 1 });
    });

    it("spans exactly one day", async () => {
      await syncBirthdays("cal-1", TOKEN);

      const { start, end } = eventArgAt(0);
      expect(Math.round((end.getTime() - start.getTime()) / 86_400_000)).toBe(1);
    });

    it("falls back to first and last name when no display name is set", async () => {
      h.state.members = [{ ...(h.state.members[0] as object), name: null }];

      await syncBirthdays("cal-1", TOKEN);

      expect(eventArgAt(0).summary).toBe("🎂 Ada Member's Birthday");
    });

    it("lands on the stated day west of UTC, not the day before", async () => {
      // The regression this file's fix addresses. `new Date("1990-06-15")` is UTC
      // midnight, and createCampEvent formats all-day events with local Y/M/D, so
      // reading the month and day with local accessors produced 14 June in the Americas.
      process.env.TZ = "America/Los_Angeles";
      try {
        // Guard the guard: if the runtime ignored the TZ change, every assertion below
        // would hold under UTC too and the test would pass without testing anything.
        // Node re-reads process.env.TZ on each Date construction (nodejs/node#38642),
        // but assert it rather than trust it.
        expect(new Date("1990-06-15").getDate(), "TZ change did not take effect").toBe(14);
        await syncBirthdays("cal-1", TOKEN);

        expect(localYMD(eventArgAt(0).start)).toBe("2026-06-15");
      } finally {
        process.env.TZ = ORIGINAL_TZ;
      }
    });
  });

  describe("syncTravelDates", () => {
    it("scopes both reads to the caller's org", async () => {
      await syncTravelDates("cal-1", TOKEN);

      expect(whereFor("memberCampYears")).toContain("org-1");
      expect(whereFor("profiles")).toContain("org-1");
    });

    it("refuses when the rendered scope is no longer valid", async () => {
      h.mockResolveScope.mockRejectedValue(new Error("Event is not available"));

      const result = await syncTravelDates("cal-1", TOKEN);

      expect(result.success).toBe(false);
      expect(h.mockCreateCampEvent).not.toHaveBeenCalled();
    });

    it("for an event, pushes that event's participation travel dates only", async () => {
      h.mockResolveScope.mockResolvedValue({ kind: "event", event: { id: "event-a" }, year: 2026 });
      h.state.eventRows = [{ userId: "member-1", arrivalDate: "2026-08-22", departureDate: null }];

      const result = await syncTravelDates("cal-1", "event-a");

      const query = h.state.queries.find((q) => q.table === "eventParticipations");
      expect(boundValues(query?.where)).toEqual(["org-1", "event-a"]);
      expect(notNullColumns(query?.where)).toEqual([
        "eventParticipations.arrivalDate",
        "eventParticipations.departureDate",
      ]);
      expect(h.state.queries.some((q) => q.table === "memberCampYears")).toBe(false);
      expect(eventArgAt(0)).toMatchObject({ summary: "🚗 Ada Member arrives" });
      expect(localYMD(eventArgAt(0).start)).toBe("2026-08-22");
      expect(result).toMatchObject({ success: true, data: { created: 1 } });
    });

    it("creates an arrival and a departure event for a full round trip", async () => {
      const result = await syncTravelDates("cal-1", TOKEN);

      expect(h.mockCreateCampEvent).toHaveBeenCalledTimes(2);
      expect(eventArgAt(0).summary).toBe("🚗 Ada Member arrives");
      expect(eventArgAt(1).summary).toBe("👋 Ada Member departs");
      expect(result.success).toBe(true);
      if (result.success) expect(result.data).toEqual({ created: 2 });
    });

    it("creates only an arrival when there is no departure date", async () => {
      h.state.campYears = [{ userId: "member-1", arrivalDate: "2026-08-20", departureDate: null }];

      const result = await syncTravelDates("cal-1", TOKEN);

      expect(h.mockCreateCampEvent).toHaveBeenCalledTimes(1);
      expect(result.success).toBe(true);
      if (result.success) expect(result.data).toEqual({ created: 1 });
    });

    it("does not drop a member who only has a departure date", async () => {
      // The read deliberately ORs the two columns; narrowing it to arrival alone would
      // silently skip anyone who registered a departure but no arrival.
      //
      // The row fixture alone cannot catch that — the db mock returns whatever is staged
      // regardless of the where clause — so the filter itself is asserted.
      h.state.campYears = [{ userId: "member-1", arrivalDate: null, departureDate: "2026-09-01" }];

      const result = await syncTravelDates("cal-1", TOKEN);

      const filtered = notNullColumns(h.state.queries.find((q) => q.table === "memberCampYears")?.where);
      expect(filtered).toEqual(
        expect.arrayContaining(["memberCampYears.arrivalDate", "memberCampYears.departureDate"]),
      );
      expect(eventArgAt(0).summary).toBe("👋 Ada Member departs");
      expect(result.success).toBe(true);
      if (result.success) expect(result.data).toEqual({ created: 1 });
    });

    it("skips a camp-year row whose profile is missing", async () => {
      h.state.members = [];

      const result = await syncTravelDates("cal-1", TOKEN);

      // A dangling userId must not produce an event titled after nobody. Asserting
      // success explicitly matters here: without the `continue`, reading `profile.name`
      // throws, and a bare `if (result.success)` would skip the check instead of failing.
      expect(result.success).toBe(true);
      expect(h.mockCreateCampEvent).not.toHaveBeenCalled();
      if (result.success) expect(result.data).toEqual({ created: 0 });
    });

    it("returns early when nobody has travel dates", async () => {
      h.state.campYears = [];

      const result = await syncTravelDates("cal-1", TOKEN);

      expect(h.state.queries.some((q) => q.table === "profiles")).toBe(false);
      expect(result.success).toBe(true);
      if (result.success) expect(result.data).toEqual({ created: 0 });
    });

    it("lands on the stated days west of UTC, not the days before", async () => {
      process.env.TZ = "America/Los_Angeles";
      try {
        // Guard the guard: if the runtime ignored the TZ change, every assertion below
        // would hold under UTC too and the test would pass without testing anything.
        // Node re-reads process.env.TZ on each Date construction (nodejs/node#38642),
        // but assert it rather than trust it.
        expect(new Date("1990-06-15").getDate(), "TZ change did not take effect").toBe(14);
        await syncTravelDates("cal-1", TOKEN);

        expect(localYMD(eventArgAt(0).start)).toBe("2026-08-20");
        expect(localYMD(eventArgAt(1).start)).toBe("2026-09-01");
      } finally {
        process.env.TZ = ORIGINAL_TZ;
      }
    });
  });
});
