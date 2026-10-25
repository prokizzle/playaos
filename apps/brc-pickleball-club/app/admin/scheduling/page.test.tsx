import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import SchedulingPage from "./page";
const m = vi.hoisted(() => ({ session: vi.fn(), settings: vi.fn(), status: vi.fn(), calendars: vi.fn() }));
vi.mock("@/lib/playaos/session", () => ({ getSession: m.session }));
vi.mock("@/lib/playaos/scheduling", () => ({
  readSchedulingSettings: m.settings,
  getCalendarStatus: m.status,
  listCalendars: m.calendars,
}));
vi.mock("./_components/AvailabilityForm", () => ({ AvailabilityForm: () => <p>Availability editor</p> }));
vi.mock("./_components/BookingTokenForm", () => ({ BookingTokenForm: () => <p>Configured link selector</p> }));
vi.mock("./actions", () => ({ connectCalendar: vi.fn(), removeCalendar: vi.fn() }));
vi.mock("@playaos/ui", () => ({ PageHeader: ({ title }: { title: string }) => <h1>{title}</h1> }));
vi.mock("next/navigation", () => ({
  redirect: () => {
    throw new Error("REDIRECT");
  },
}));
beforeEach(() => {
  vi.resetAllMocks();
  m.session.mockResolvedValue({ claims: { role: "admin" } });
});
it("keeps read failure distinct from empty configuration", async () => {
  m.settings.mockRejectedValue(new Error("503"));
  expect(renderToStaticMarkup(await SchedulingPage())).toContain("Scheduling is unavailable");
  m.settings.mockResolvedValue({ interviewer: null, googleConnected: false, bookingLinks: [] });
  const html = renderToStaticMarkup(await SchedulingPage());
  expect(html).toContain("No active booking links");
  expect(html).toContain("not configured");
  expect(m.status).not.toHaveBeenCalled();
  expect(m.calendars).not.toHaveBeenCalled();
});
it("does not invent booking configuration on older server snapshots", async () => {
  m.settings.mockResolvedValue({ interviewer: null, googleConnected: false });
  expect(renderToStaticMarkup(await SchedulingPage())).toContain("Booking link configuration is unavailable");
});
it("keeps calendar outage distinct from disconnected prerequisite", async () => {
  m.settings.mockResolvedValue({
    interviewer: { id: "row" },
    availability: [],
    googleConnected: true,
    bookingLinks: [],
  });
  m.status.mockRejectedValue(new Error("503"));
  m.calendars.mockResolvedValue({ calendars: [] });
  expect(renderToStaticMarkup(await SchedulingPage())).toContain("Calendar status is unavailable");
});

function configured(googleConnected = true) {
  m.settings.mockResolvedValue({ interviewer: { id: "row" }, availability: [], googleConnected, bookingLinks: [] });
}
it("keeps configured sync and disconnect available without listing calendars", async () => {
  configured();
  m.status.mockResolvedValue({ connected: true, provider: "google", calendarId: "primary" });
  m.calendars.mockRejectedValue(new Error("provider list outage"));
  const html = renderToStaticMarkup(await SchedulingPage());
  expect(html).toContain("Calendar sync configured");
  expect(html).toContain("Disconnect");
  expect(html).not.toContain("Calendar status is unavailable");
  expect(m.calendars).not.toHaveBeenCalled();
});
it("OAuth presence with a manual provider offers selection rather than claiming sync", async () => {
  configured();
  m.status.mockResolvedValue({ connected: true, provider: "manual", calendarId: "primary" });
  m.calendars.mockResolvedValue({ calendars: [{ id: "calendar", summary: "Calendar choice" }] });
  const html = renderToStaticMarkup(await SchedulingPage());
  expect(html).toContain("Calendar choice");
  expect(html).toContain("Connect calendar");
  expect(html).not.toContain("Disconnect");
  expect(html).not.toContain("Calendar sync configured");
});
it("keeps calendar selection failure distinct from stored status failure", async () => {
  configured();
  m.status.mockResolvedValue({ connected: true, provider: "manual", calendarId: "primary" });
  m.calendars.mockRejectedValue(new Error("outage"));
  const html = renderToStaticMarkup(await SchedulingPage());
  expect(html).toContain("Calendar selection is unavailable");
  expect(html).not.toContain("Calendar status is unavailable");
});
it("allows removing stored google configuration after OAuth tokens are lost", async () => {
  configured(false);
  m.status.mockResolvedValue({ connected: false, provider: "google", calendarId: "primary" });
  const html = renderToStaticMarkup(await SchedulingPage());
  expect(html).toContain("Calendar sync configured");
  expect(html).toContain("Google authorization is missing");
  expect(html).toContain("Disconnect");
  expect(m.calendars).not.toHaveBeenCalled();
});
it("does not list calendars or show activation when authorization is absent", async () => {
  configured(false);
  m.status.mockResolvedValue({ connected: false, provider: "manual", calendarId: "primary" });
  const html = renderToStaticMarkup(await SchedulingPage());
  expect(html).toContain("authorization is not connected");
  expect(html).not.toContain("Connect calendar");
  expect(html).not.toContain("Disconnect");
  expect(m.calendars).not.toHaveBeenCalled();
});
it("keeps an actual empty calendar list distinct from a list outage", async () => {
  configured();
  m.status.mockResolvedValue({ connected: true, provider: "external", calendarId: null });
  m.calendars.mockResolvedValue({ calendars: [] });
  const html = renderToStaticMarkup(await SchedulingPage());
  expect(html).toContain("No selectable calendars");
  expect(html).not.toContain("unavailable");
});
