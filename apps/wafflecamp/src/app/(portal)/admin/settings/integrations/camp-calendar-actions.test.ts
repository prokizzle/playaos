import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockSingle, mockFrom } = vi.hoisted(() => {
  const mockSingle = vi.fn();
  const mockEq = vi.fn().mockResolvedValue({ error: null });
  const mockUpdate = vi.fn().mockReturnValue({ eq: mockEq });
  const mockSelectEq = vi.fn().mockReturnValue({ single: mockSingle });
  const mockFrom = vi.fn().mockReturnValue({
    select: vi.fn().mockReturnValue({ single: mockSingle, eq: mockSelectEq }),
    update: mockUpdate,
  });
  return { mockSingle, mockFrom };
});

vi.mock("@/lib/errors/handler", () => ({
  withErrorHandling: (fn: () => unknown) => fn(),
}));
vi.mock("@/lib/errors/helpers", () => ({
  requireAuth: vi.fn().mockResolvedValue({ id: "user-123" }),
}));
vi.mock("@/lib/errors/errors", () => ({
  ForbiddenError: class extends Error {},
}));
vi.mock("@/lib/google/tokens", () => ({
  getValidGoogleAccessToken: vi.fn().mockResolvedValue("token-abc"),
}));
vi.mock("@/lib/google/calendar", () => ({
  listCalendars: vi.fn().mockResolvedValue([{ id: "cal-1", summary: "My Calendar", primary: true }]),
  createCalendar: vi.fn().mockResolvedValue({ id: "new-cal-id", summary: "Waffles & House" }),
}));
vi.mock("@/lib/cache", () => ({ invalidate: { adminIntegrations: vi.fn() } }));
vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: vi.fn().mockReturnValue({ from: mockFrom }),
}));

import {
  createAndSaveCampCalendar,
  getCampCalendarConfig,
  getWritableCalendars,
  saveCampCalendar,
} from "./camp-calendar-actions";

describe("getCampCalendarConfig", () => {
  it("returns null when no calendar is configured", async () => {
    mockSingle.mockResolvedValue({
      data: { camp_google_calendar_id: null, camp_google_calendar_name: null },
      error: null,
    });
    const result = await getCampCalendarConfig();
    expect(result).toBeNull();
  });

  it("returns config when calendar is configured", async () => {
    mockSingle.mockResolvedValue({
      data: { camp_google_calendar_id: "cal-xyz", camp_google_calendar_name: "Waffles & House" },
      error: null,
    });
    const result = await getCampCalendarConfig();
    expect(result).toEqual({ id: "cal-xyz", name: "Waffles & House" });
  });

  it("falls back to calendar ID when name is null (line 37 ?? right branch)", async () => {
    mockSingle.mockResolvedValue({
      data: { camp_google_calendar_id: "cal-xyz", camp_google_calendar_name: null },
      error: null,
    });
    const result = await getCampCalendarConfig();
    expect(result).toEqual({ id: "cal-xyz", name: "cal-xyz" });
  });
});

describe("saveCampCalendar — input shape", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSingle.mockResolvedValue({ data: { role: "admin", admin_roles: ["super_admin"] }, error: null });
  });

  it.each([
    { name: "short ASCII", calendarId: "cal-1", calendarName: "Camp Calendar" },
    { name: "long ASCII (200 chars)", calendarId: "c".repeat(200), calendarName: "n".repeat(200) },
    { name: "unicode + emoji", calendarId: "cal-🗓-üñîçødé", calendarName: "Waffles & House 🧇" },
    { name: "email-like address", calendarId: "[email protected]", calendarName: "Group Calendar" },
    { name: "whitespace + punctuation", calendarId: "cal\twith\tspaces", calendarName: "Name, with! punctuation?" },
  ])("accepts $name", async ({ calendarId, calendarName }) => {
    await expect(saveCampCalendar(calendarId, calendarName)).resolves.toBeUndefined();
  });
});

describe("saveCampCalendar — authorization", () => {
  it("throws ForbiddenError when user is not a super admin", async () => {
    mockSingle.mockResolvedValue({ data: { role: "member", admin_roles: [], is_developer: false }, error: null });

    await expect(saveCampCalendar("cal-1", "Test")).rejects.toThrow("Only super admins");
  });
});

describe("getWritableCalendars", () => {
  it("returns list of writable calendars for the authenticated user", async () => {
    const result = await getWritableCalendars();
    expect(result).toEqual([{ id: "cal-1", summary: "My Calendar", primary: true }]);
  });
});

describe("createAndSaveCampCalendar", () => {
  it("creates a new calendar and saves its ID to app_config", async () => {
    mockSingle.mockResolvedValue({ data: { role: "admin", admin_roles: ["super_admin"] }, error: null });

    const result = await createAndSaveCampCalendar();

    expect(result).toEqual({ id: "new-cal-id", name: "Waffles & House" });
  });

  it("throws ForbiddenError when user is not a super admin", async () => {
    mockSingle.mockResolvedValue({ data: { role: "member", admin_roles: [], is_developer: false }, error: null });

    await expect(createAndSaveCampCalendar()).rejects.toThrow("Only super admins");
  });
});
