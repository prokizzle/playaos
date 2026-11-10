import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  createAndSaveCampCalendar,
  getCampCalendarConfig,
  getWritableCalendars,
  saveCampCalendar,
} from "./camp-calendar-actions";

const mockFindFirst = vi.fn();
const mockInsertValues = vi.fn().mockReturnValue({ onConflictDoUpdate: vi.fn().mockResolvedValue([]) });

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      appConfig: { findFirst: (...args: unknown[]) => mockFindFirst(...args) },
    },
    insert: () => ({ values: (...args: unknown[]) => mockInsertValues(...args) }),
  },
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "user-1",
    userId: "user-1",
    clerkUserId: "clerk-1",
    clerkOrgId: "clerk-org-1",
    role: "super_admin",
    email: "test@example.com",
  }),
}));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { adminIntegrations: vi.fn() },
}));

vi.mock("@playa-os/portal-data/google/tokens", () => ({
  getValidGoogleAccessToken: vi.fn().mockResolvedValue("fake-access-token"),
}));

vi.mock("@playa-os/portal-data/google/calendar", () => ({
  createCalendar: vi.fn().mockResolvedValue({ id: "new-cal-id", summary: "New Camp Calendar" }),
  listCalendars: vi.fn().mockResolvedValue([
    { id: "cal-1", summary: "Primary", primary: true },
    { id: "cal-2", summary: "Camp Events", primary: false },
  ]),
}));

const resolveCampCalendarSelection = vi.fn();
vi.mock("@playa-os/portal-data/google/camp-calendar", () => ({
  resolveCampCalendarSelection: (...a: unknown[]) => resolveCampCalendarSelection(...a),
}));

describe("getCampCalendarConfig", () => {
  beforeEach(() => {
    resolveCampCalendarSelection.mockReset();
  });

  it("returns config when configured (no token dependency)", async () => {
    resolveCampCalendarSelection.mockResolvedValueOnce({
      source: "legacy",
      calendar: { id: "cal-123", name: "Camp Calendar" },
    });

    const result = await getCampCalendarConfig();

    expect(result).toEqual({ id: "cal-123", name: "Camp Calendar" });
  });

  it("returns null when not configured", async () => {
    resolveCampCalendarSelection.mockResolvedValueOnce(null);

    const result = await getCampCalendarConfig();

    expect(result).toBeNull();
  });

  it("resolves the selection by orgId without a token / userId", async () => {
    resolveCampCalendarSelection.mockResolvedValueOnce(null);

    await getCampCalendarConfig();

    expect(resolveCampCalendarSelection).toHaveBeenCalledWith("org-1");
  });
});

describe("getCampCalendarConfig (org-preferring)", () => {
  beforeEach(() => {
    resolveCampCalendarSelection.mockReset();
  });

  it("returns the org connection's calendar when present", async () => {
    resolveCampCalendarSelection.mockResolvedValue({
      source: "org",
      calendar: { id: "org-cal", name: "Org Cal" },
    });
    const { getCampCalendarConfig } = await import("./camp-calendar-actions");
    expect(await getCampCalendarConfig()).toEqual({ id: "org-cal", name: "Org Cal" });
  });

  it("returns null when nothing is configured", async () => {
    resolveCampCalendarSelection.mockResolvedValue(null);
    const { getCampCalendarConfig } = await import("./camp-calendar-actions");
    expect(await getCampCalendarConfig()).toBeNull();
  });
});

describe("saveCampCalendar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsertValues.mockReturnValue({ onConflictDoUpdate: vi.fn().mockResolvedValue([]) });
  });

  it("saves calendar config successfully", async () => {
    const result = await saveCampCalendar("cal-123", "My Camp Calendar");

    expect(result.success).toBe(true);
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: "org-1",
        campGoogleCalendarId: "cal-123",
        campGoogleCalendarName: "My Camp Calendar",
      }),
    );
  });

  it("rejects non-super-admin users", async () => {
    const { requireAdminContext } = await import("@playa-os/portal-auth/context");
    vi.mocked(requireAdminContext).mockResolvedValueOnce({
      orgId: "org-1",
      profileId: "user-1",
      userId: "user-1",
      orgSlug: "camp",
      supabaseUserId: "sb-1",
      role: "admin",
      email: "test@example.com",
      features: null,
    } as unknown as Awaited<ReturnType<typeof requireAdminContext>>);

    const result = await saveCampCalendar("cal-123", "Test");

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toBe("Only super admins can configure the camp calendar");
      expect(result.code).toBe("FORBIDDEN");
    }
  });
});

describe("getWritableCalendars", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns writable calendars for super admins", async () => {
    const result = await getWritableCalendars();

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual([
        { id: "cal-1", summary: "Primary", primary: true },
        { id: "cal-2", summary: "Camp Events", primary: false },
      ]);
    }
  });

  it("rejects non-super-admin users", async () => {
    const { requireAdminContext } = await import("@playa-os/portal-auth/context");
    vi.mocked(requireAdminContext).mockResolvedValueOnce({
      orgId: "org-1",
      profileId: "user-1",
      userId: "user-1",
      orgSlug: "camp",
      supabaseUserId: "sb-1",
      role: "admin",
      email: "test@example.com",
      features: null,
    } as unknown as Awaited<ReturnType<typeof requireAdminContext>>);

    const result = await getWritableCalendars();

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toBe("Only super admins can configure the camp calendar");
      expect(result.code).toBe("FORBIDDEN");
    }
  });
});

describe("createAndSaveCampCalendar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsertValues.mockReturnValue({ onConflictDoUpdate: vi.fn().mockResolvedValue([]) });
  });

  it("creates a Google Calendar and saves config", async () => {
    const result = await createAndSaveCampCalendar("Waffles 2026");

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({ id: "new-cal-id", name: "New Camp Calendar" });
    }
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: "org-1",
        campGoogleCalendarId: "new-cal-id",
        campGoogleCalendarName: "New Camp Calendar",
      }),
    );
  });

  it("rejects non-super-admin users", async () => {
    const { requireAdminContext } = await import("@playa-os/portal-auth/context");
    vi.mocked(requireAdminContext).mockResolvedValueOnce({
      orgId: "org-1",
      profileId: "user-1",
      userId: "user-1",
      orgSlug: "camp",
      supabaseUserId: "sb-1",
      role: "admin",
      email: "test@example.com",
      features: null,
    } as unknown as Awaited<ReturnType<typeof requireAdminContext>>);

    const result = await createAndSaveCampCalendar("Waffles 2026");

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toBe("Only super admins can configure the camp calendar");
      expect(result.code).toBe("FORBIDDEN");
    }
    expect(mockInsertValues).not.toHaveBeenCalled();
  });
});
