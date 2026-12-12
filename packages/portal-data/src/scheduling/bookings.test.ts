import { EventReadOnlyError } from "@playa-os/portal-infra/errors/errors";
import { beforeEach, describe, expect, it, vi } from "vitest";

const orm = vi.hoisted(() => ({ eq: vi.fn() }));
vi.mock("drizzle-orm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm")>();
  orm.eq.mockImplementation(actual.eq);
  return { ...actual, eq: orm.eq };
});

const m = vi.hoisted(() => ({
  /** Ordered log of the calls the booking makes, so the tests can check lock and write order. */
  calls: [] as string[],
  /** What `tx.query.interviewBookings.findFirst` returns, call by call. */
  bookingReads: [] as unknown[],
  updates: [] as { table: unknown; values: Record<string, unknown> }[],
  inserts: 0,
  /** The application's status, as the booking reads it under the locks. */
  appStatus: "invite_sent",
}));

vi.mock("@playa-os/db/schema", () => ({
  applications: { id: "applications.id", orgId: "applications.org_id", userId: "applications.user_id" },
  interviewBookings: {
    id: "bookings.id",
    orgId: "bookings.org_id",
    applicationId: "bookings.application_id",
    interviewerId: "bookings.interviewer_id",
    status: "bookings.status",
    startsAt: "bookings.starts_at",
    endsAt: "bookings.ends_at",
  },
  interviewers: { id: "interviewers.id", orgId: "interviewers.org_id", isActive: "interviewers.is_active" },
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("../google/calendar", () => ({ cancelCalendarEvent: vi.fn(), createCalendarEvent: vi.fn() }));
vi.mock("../google/tokens", () => ({ getValidGoogleAccessToken: vi.fn() }));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { query: { interviewers: { findFirst: vi.fn().mockResolvedValue(null) } } },
}));

const TOKEN_ROW = { orgId: "org-1", applicationId: "app-1", bookingLinkId: "link-1" };
vi.mock("./tokens", () => ({
  resolveToken: vi.fn(async () => {
    m.calls.push("token");
    return TOKEN_ROW;
  }),
}));

// The org, profile, application and event locks run against real rows in the RLS run; here they
// echo the applicant the booking read first.
const lock = vi.hoisted(() => ({
  lockApplicationProfiles: vi.fn(async (_tx: unknown, _org: string, _app: string, ids: readonly string[]) => {
    m.calls.push("lockProfiles");
    return { userId: ids[0], eventId: "event-1", profiles: new Set(ids) };
  }),
  lockApplicationProfilesForWrite: vi.fn(async (_tx: unknown, _org: string, _app: string, ids: readonly string[]) => {
    m.calls.push("lockProfilesForWrite");
    return { userId: ids[0], eventId: "event-1", profiles: new Set(ids) };
  }),
}));
vi.mock("../applications/profile-write-lock", () => lock);

import type { DbSchema } from "@playa-os/db/client";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import {
  ALREADY_BOOKED,
  BOOKING_CHANGED,
  BookingConflictError,
  bookSlot,
  cancelBooking,
  rescheduleBooking,
  SLOT_TAKEN,
} from "./bookings";

const APPLICANT = "applicant-profile";
const INTERVIEWER = { id: "interviewer-1", userId: "interviewer-profile" };
const OLD_BOOKING = {
  id: "old-booking",
  interviewerId: INTERVIEWER.id,
  googleEventId: null,
  candidateName: "Applicant",
  candidateEmail: "applicant@example.com",
};
const SLOT = "2026-08-20T15:00:00.000Z";
const HALF_HOUR = 30 * 60_000;

const tx = {
  execute: vi.fn(async () => {
    m.calls.push("slotLock");
  }),
  select: () => ({ from: () => ({ where: async () => [{ userId: APPLICANT, status: m.appStatus }] }) }),
  query: {
    interviewers: { findFirst: vi.fn(async () => INTERVIEWER) },
    interviewBookings: { findFirst: vi.fn(async () => m.bookingReads.shift()) },
  },
  insert: () => ({
    values: () => ({
      returning: async () => {
        m.calls.push("insert");
        m.inserts += 1;
        return [{ id: "new-booking" }];
      },
    }),
  }),
  update: (table: unknown) => ({
    set: (values: Record<string, unknown>) => ({
      where: async () => {
        m.calls.push(values.status === "cancelled" ? "cancel" : "update");
        m.updates.push({ table, values });
      },
    }),
  }),
};
const client = {
  transaction: async <T>(fn: (t: typeof tx) => Promise<T>) => fn(tx),
} as unknown as PostgresJsDatabase<DbSchema>;

const input = { slotUtcStart: SLOT, name: "Applicant", email: "applicant@example.com" };

beforeEach(() => {
  m.calls = [];
  m.bookingReads = [];
  m.updates = [];
  m.inserts = 0;
  m.appStatus = "invite_sent";
  lock.lockApplicationProfiles.mockClear();
  lock.lockApplicationProfilesForWrite.mockClear();
});

describe("bookSlot (playa-0i3qp.11.2.39)", () => {
  it("takes the slot lock, then the applicant's and interviewer's profiles and the event, before any write", async () => {
    expect(await bookSlot(client, "tok", HALF_HOUR, input)).toEqual({
      bookingId: "new-booking",
      applicationStatus: "interview_scheduled",
    });
    expect(lock.lockApplicationProfilesForWrite).toHaveBeenCalledWith(tx, "org-1", "app-1", [
      APPLICANT,
      INTERVIEWER.userId,
    ]);
    expect(m.calls).toEqual(["token", "slotLock", "lockProfilesForWrite", "insert", "update"]);
  });

  it("refuses an archived event before any write", async () => {
    lock.lockApplicationProfilesForWrite.mockRejectedValueOnce(new EventReadOnlyError());
    await expect(bookSlot(client, "tok", HALF_HOUR, input)).rejects.toBeInstanceOf(EventReadOnlyError);
    expect(m.inserts).toBe(0);
    expect(m.updates).toEqual([]);
  });

  it("refuses when the applicant changed between the read and the lock", async () => {
    lock.lockApplicationProfilesForWrite.mockResolvedValueOnce({
      userId: "someone-else",
      eventId: "event-1",
      profiles: new Set(),
    });
    await expect(bookSlot(client, "tok", HALF_HOUR, input)).rejects.toThrow("Application changed during booking");
    expect(m.inserts).toBe(0);
  });

  it("refuses a slot the interviewer's other booking holds", async () => {
    // No other booking for the application, then the interviewer's overlapping one.
    m.bookingReads = [undefined, { id: "other" }];
    const error = await bookSlot(client, "tok", HALF_HOUR, input).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(BookingConflictError);
    expect(error).toMatchObject({ code: "slot_taken", message: SLOT_TAKEN });
    expect(m.inserts).toBe(0);
  });

  it("scopes the slot conflict to the chosen interviewer (playa-0i3qp.11.2.39 review)", async () => {
    orm.eq.mockClear();
    await bookSlot(client, "tok", HALF_HOUR, input);
    expect(orm.eq).toHaveBeenCalledWith("bookings.interviewer_id", INTERVIEWER.id);
  });

  it("refuses a second active booking for the application (playa-0i3qp.11.2.39 review)", async () => {
    m.bookingReads = [{ id: "existing" }];
    const error = await bookSlot(client, "tok", HALF_HOUR, input).catch((caught: unknown) => caught);
    expect(error).toMatchObject({ code: "already_booked", message: ALREADY_BOOKED });
    expect(m.inserts).toBe(0);
    expect(m.updates).toEqual([]);
  });

  it("counts only confirmed bookings, so a completed or no-show interview allows a follow-up", async () => {
    orm.eq.mockClear();
    await bookSlot(client, "tok", HALF_HOUR, input);
    expect(orm.eq).toHaveBeenCalledWith("bookings.application_id", "app-1");
    expect(orm.eq).toHaveBeenCalledWith("bookings.status", "confirmed");
  });
});

describe("bookSlot application status guard (API-04)", () => {
  it.each(["rejected", "approved", "spam", "waitlisted", "interviewed"])(
    "refuses to book, and never rewrites the status, for a %s application",
    async (status) => {
      m.appStatus = status;
      const error = await bookSlot(client, "tok", HALF_HOUR, input).catch((caught: unknown) => caught);
      expect(error).toMatchObject({ code: "not_bookable" });
      expect(m.inserts).toBe(0);
      expect(m.updates).toEqual([]);
    },
  );

  it("still books an interview_scheduled application (a reschedule)", async () => {
    m.appStatus = "interview_scheduled";
    await expect(bookSlot(client, "tok", HALF_HOUR, input)).resolves.toMatchObject({ bookingId: "new-booking" });
  });
});

describe("rescheduleBooking (playa-0i3qp.11.2.39)", () => {
  it("cancels the old booking in the same transaction, after the checks and before the insert", async () => {
    // The old booking read unlocked, the same booking re-read under the locks, no other booking for
    // the application (the old one is excluded), then no slot conflict.
    m.bookingReads = [OLD_BOOKING, OLD_BOOKING, undefined, undefined];
    expect(await rescheduleBooking(client, "tok", HALF_HOUR, SLOT)).toEqual({
      bookingId: "new-booking",
      applicationStatus: "interview_scheduled",
    });
    expect(m.calls).toEqual(["token", "slotLock", "lockProfilesForWrite", "cancel", "insert", "update"]);
  });

  it("keeps the old booking when an archived event refuses the reschedule", async () => {
    m.bookingReads = [OLD_BOOKING];
    lock.lockApplicationProfilesForWrite.mockRejectedValueOnce(new EventReadOnlyError());
    await expect(rescheduleBooking(client, "tok", HALF_HOUR, SLOT)).rejects.toBeInstanceOf(EventReadOnlyError);
    expect(m.updates).toEqual([]);
    expect(m.inserts).toBe(0);
  });

  it("keeps the old booking when the new slot is taken", async () => {
    m.bookingReads = [OLD_BOOKING, OLD_BOOKING, undefined, { id: "other" }];
    await expect(rescheduleBooking(client, "tok", HALF_HOUR, SLOT)).rejects.toMatchObject({ code: "slot_taken" });
    expect(m.updates).toEqual([]);
  });

  it("keeps the old booking when the application holds another active booking", async () => {
    m.bookingReads = [OLD_BOOKING, OLD_BOOKING, { id: "second" }];
    await expect(rescheduleBooking(client, "tok", HALF_HOUR, SLOT)).rejects.toMatchObject({
      code: "already_booked",
    });
    expect(m.updates).toEqual([]);
    expect(m.inserts).toBe(0);
  });

  it("refuses when a concurrent reschedule replaced the old booking first (playa-0i3qp.11.2.39 review)", async () => {
    // Read unlocked: the old booking. Re-read under the application lock: the other reschedule's.
    m.bookingReads = [OLD_BOOKING, { ...OLD_BOOKING, id: "other-replacement" }];
    await expect(rescheduleBooking(client, "tok", HALF_HOUR, SLOT)).rejects.toMatchObject({
      code: "booking_changed",
      message: BOOKING_CHANGED,
    });
    expect(m.updates).toEqual([]);
    expect(m.inserts).toBe(0);
  });

  it("refuses when a concurrent cancel committed first, so the cancel is not undone", async () => {
    m.bookingReads = [OLD_BOOKING, undefined];
    await expect(rescheduleBooking(client, "tok", HALF_HOUR, SLOT)).rejects.toThrow(BOOKING_CHANGED);
    expect(m.updates).toEqual([]);
    expect(m.inserts).toBe(0);
  });

  it("refuses when there is no booking to reschedule", async () => {
    m.bookingReads = [undefined];
    await expect(rescheduleBooking(client, "tok", HALF_HOUR, SLOT)).rejects.toThrow("No active booking found");
    expect(lock.lockApplicationProfilesForWrite).not.toHaveBeenCalled();
  });
});

describe("cancelBooking (playa-0i3qp.11.2.39)", () => {
  beforeEach(() => {
    m.appStatus = "interview_scheduled";
  });

  it.each(["rejected", "approved", "interviewed", "invite_sent"])(
    "never rewrites the status of a %s application (API-04)",
    async (status) => {
      m.appStatus = status;
      m.bookingReads = [OLD_BOOKING];
      const error = await cancelBooking(client, "tok").catch((caught: unknown) => caught);
      expect(error).toMatchObject({ code: "not_bookable" });
      expect(m.updates).toEqual([]);
    },
  );

  it("only cancels a confirmed booking, never a completed or no-show one (API-04)", async () => {
    m.bookingReads = [OLD_BOOKING];
    orm.eq.mockClear();
    await cancelBooking(client, "tok");
    expect(orm.eq).toHaveBeenCalledWith("bookings.status", "confirmed");
  });

  it("is allowed on an archived event: locks the applicant's profile and the application, with no event check", async () => {
    m.bookingReads = [OLD_BOOKING];
    expect(await cancelBooking(client, "tok")).toEqual({ bookingId: "old-booking", applicationStatus: "invite_sent" });
    expect(lock.lockApplicationProfiles).toHaveBeenCalledWith(tx, "org-1", "app-1", [APPLICANT]);
    expect(lock.lockApplicationProfilesForWrite).not.toHaveBeenCalled();
    expect(m.calls).toEqual(["token", "lockProfiles", "cancel", "update"]);
  });

  it("refuses when there is no active booking", async () => {
    m.bookingReads = [undefined];
    await expect(cancelBooking(client, "tok")).rejects.toThrow("No active booking found");
    expect(m.updates).toEqual([]);
  });
});
