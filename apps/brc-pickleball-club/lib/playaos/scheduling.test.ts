import { beforeEach, expect, it, vi } from "vitest";
import type { BrcAdminContext } from "./admin-context";
import { createBookingToken, getSlots, selectCalendar, setAvailability, disconnectCalendar } from "./scheduling";
const m = vi.hoisted(() => ({
  application: vi.fn(),
  settings: vi.fn(),
  set: vi.fn(),
  create: vi.fn(),
  list: vi.fn(),
  select: vi.fn(),
  disconnect: vi.fn(),
  slots: vi.fn(),
}));
vi.mock("./application", () => ({ getApplication: m.application }));
vi.mock("./client", () => ({ playaos: { schedule: { getSlots: m.slots } } }));
const ctx = {
  claims: { profileId: "camp-profile", sub: "auth-subject" },
  client: {
    scheduling: { adminSettings: m.settings },
    admin: {
      scheduling: {
        availability: { set: m.set },
        bookingTokens: { create: m.create },
        calendar: { listCalendars: m.list, select: m.select, disconnect: m.disconnect },
      },
    },
  },
} as unknown as BrcAdminContext;
beforeEach(() => {
  vi.resetAllMocks();
  m.application.mockResolvedValue({ id: "app" });
  m.settings.mockResolvedValue({
    interviewer: { id: "interviewer-row" },
    googleConnected: false,
    availability: [],
    bookingLinks: [{ id: "configured", title: "Camp" }],
  });
});
it("uses the actor-resolved interviewer row rather than profile/auth subject", async () => {
  await setAvailability(ctx, []);
  expect(m.set).toHaveBeenCalledWith("interviewer-row", { windows: [] });
  m.settings.mockResolvedValue({ interviewer: null });
  await expect(setAvailability(ctx, [])).rejects.toThrow("not configured");
  expect(m.set).toHaveBeenCalledTimes(1);
});
it("rejects foreign or unavailable booking configuration before token creation", async () => {
  await expect(createBookingToken(ctx, "app", "foreign")).rejects.toThrow("unavailable");
  expect(m.create).not.toHaveBeenCalled();
  await createBookingToken(ctx, "app", "configured");
  expect(m.create).toHaveBeenCalledWith({ applicationId: "app", bookingLinkId: "configured" });
});
it("does not activate calendar access without OAuth prerequisite or select foreign calendars", async () => {
  await expect(selectCalendar(ctx, "other")).rejects.toThrow("not connected");
  expect(m.list).not.toHaveBeenCalled();
  m.settings.mockResolvedValue({ interviewer: { id: "interviewer-row" }, googleConnected: true });
  m.list.mockResolvedValue({ calendars: [{ id: "mine", summary: "My calendar" }] });
  await expect(selectCalendar(ctx, "other")).rejects.toThrow("not available");
  expect(m.select).not.toHaveBeenCalled();
  await selectCalendar(ctx, "mine");
  expect(m.select).toHaveBeenCalledWith("interviewer-row", { calendarId: "mine", calendarName: "My calendar" });
});
it("preserves public opaque booking token calls without human credentials", async () => {
  await getSlots("opaque-token");
  expect(m.slots).toHaveBeenCalledWith("opaque-token");
  expect(m.settings).not.toHaveBeenCalled();
});

it("denies stale-year, foreign or missing applications before creating a token", async () => {
  m.application.mockResolvedValue(null);
  await expect(createBookingToken(ctx, "missing", "configured")).rejects.toThrow("current camp year");
  m.application.mockRejectedValue(new Error("Application does not belong to the current camp and year."));
  for (const id of ["past-year", "foreign-camp"])
    await expect(createBookingToken(ctx, id, "configured")).rejects.toThrow("current camp and year");
  expect(m.create).not.toHaveBeenCalled();
  expect(m.application).toHaveBeenLastCalledWith(ctx, "foreign-camp");
});

it("rejects replacement or clearing when freshly read availability uses another timezone", async () => {
  m.settings.mockResolvedValue({
    interviewer: { id: "interviewer-row" },
    availability: [{ dayOfWeek: 1, startTime: "09:00:00", endTime: "10:00:00", timezone: "Europe/London" }],
  });
  await expect(setAvailability(ctx, [])).rejects.toThrow("cannot preserve");
  await expect(setAvailability(ctx, [{ dayOfWeek: 1, startTime: "09:00:00", endTime: "10:00:00" }])).rejects.toThrow(
    "cannot preserve",
  );
  expect(m.set).not.toHaveBeenCalled();
});

it("normalizes only exact-minute database values to the actual PUT validator format", async () => {
  m.settings.mockResolvedValue({
    interviewer: { id: "interviewer-row" },
    availability: [{ dayOfWeek: 1, startTime: "09:00:00", endTime: "10:00:00", timezone: "America/Los_Angeles" }],
  });
  m.set.mockImplementation(async (_id, payload: { windows: { startTime: string; endTime: string }[] }) => {
    if (
      payload.windows.some((window) => !/^\d{2}:\d{2}$/.test(window.startTime) || !/^\d{2}:\d{2}$/.test(window.endTime))
    )
      throw new Error("API400: HH:mm required");
    return { windows: { count: payload.windows.length } };
  });
  await expect(setAvailability(ctx, [{ dayOfWeek: 1, startTime: "09:00:00", endTime: "10:00:00" }])).resolves.toEqual({
    windows: { count: 1 },
  });
  expect(m.set).toHaveBeenCalledWith("interviewer-row", {
    windows: [{ dayOfWeek: 1, startTime: "09:00", endTime: "10:00" }],
  });
  await expect(setAvailability(ctx, [{ dayOfWeek: 1, startTime: "09:00:30", endTime: "10:00:30" }])).rejects.toThrow(
    "whole minutes",
  );
  expect(m.set).toHaveBeenCalledTimes(1);
});
it("rejects replacement and clearing when fresh canonical windows contain nonzero seconds", async () => {
  m.settings.mockResolvedValue({
    interviewer: { id: "interviewer-row" },
    availability: [{ dayOfWeek: 1, startTime: "09:00:30", endTime: "10:00:30", timezone: "America/Los_Angeles" }],
  });
  await expect(setAvailability(ctx, [])).rejects.toThrow("seconds this editor cannot preserve");
  await expect(setAvailability(ctx, [{ dayOfWeek: 1, startTime: "09:00", endTime: "10:00" }])).rejects.toThrow(
    "seconds this editor cannot preserve",
  );
  expect(m.set).not.toHaveBeenCalled();
});

it("removes stored calendar configuration without requiring OAuth tokens", async () => {
  m.settings.mockResolvedValue({ interviewer: { id: "interviewer-row" }, googleConnected: false });
  await disconnectCalendar(ctx);
  expect(m.disconnect).toHaveBeenCalledWith("interviewer-row");
  expect(m.list).not.toHaveBeenCalled();
});
