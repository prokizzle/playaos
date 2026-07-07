import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  requirePlatformUser,
  requireOrgAccess,
  update,
  del,
  getValidOrgGoogleAccessToken,
  deleteOrgGoogleConnection,
  getOrgGoogleConnection,
  listCalendars,
} = vi.hoisted(() => ({
  requirePlatformUser: vi.fn(),
  requireOrgAccess: vi.fn(),
  update: vi.fn(),
  del: vi.fn(),
  getValidOrgGoogleAccessToken: vi.fn(),
  deleteOrgGoogleConnection: vi.fn(),
  getOrgGoogleConnection: vi.fn(),
  listCalendars: vi.fn(),
}));

vi.mock("@/lib/platform-auth", () => ({
  requirePlatformUser: (...a: unknown[]) => requirePlatformUser(...a),
  requireOrgAccess: (...a: unknown[]) => requireOrgAccess(...a),
}));

vi.mock("@playa-os/db", () => ({
  dbAdmin: { update: (...a: unknown[]) => update(...a), delete: (...a: unknown[]) => del(...a) },
  orgGoogleConnections: { orgId: "org_id" },
}));

vi.mock("@playa-os/portal-data/google/tokens", () => ({
  getValidOrgGoogleAccessToken: (...a: unknown[]) => getValidOrgGoogleAccessToken(...a),
  deleteOrgGoogleConnection: (...a: unknown[]) => deleteOrgGoogleConnection(...a),
  getOrgGoogleConnection: (...a: unknown[]) => getOrgGoogleConnection(...a),
}));

vi.mock("@playa-os/portal-data/google/calendar", () => ({
  listCalendars: (...a: unknown[]) => listCalendars(...a),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { disconnectOrgGoogle, listOrgWritableCalendars, pickOrgCampCalendar } from "./google-calendar-actions";

describe("platform org google calendar actions", () => {
  beforeEach(() => {
    requirePlatformUser.mockReset();
    requireOrgAccess.mockReset();
    update.mockReset();
    del.mockReset();
    getValidOrgGoogleAccessToken.mockReset();
    deleteOrgGoogleConnection.mockReset();
    getOrgGoogleConnection.mockReset();
    listCalendars.mockReset();
    requirePlatformUser.mockResolvedValue({ id: "u1" });
    requireOrgAccess.mockResolvedValue({ id: "org-1", name: "C", slug: "c" });
    getOrgGoogleConnection.mockResolvedValue({ calendar_id: null, calendar_name: null });
  });

  it("pickOrgCampCalendar persists calendar id + name", async () => {
    const where = vi.fn().mockResolvedValue(undefined);
    const set = vi.fn().mockReturnValue({ where });
    update.mockReturnValue({ set });

    const result = await pickOrgCampCalendar("org-1", "cal-1", "Camp Cal");

    expect(result).toEqual({ success: true });
    expect(set).toHaveBeenCalledWith(expect.objectContaining({ calendarId: "cal-1", calendarName: "Camp Cal" }));
  });

  it("pickOrgCampCalendar rejects unauthorized", async () => {
    requireOrgAccess.mockResolvedValue(null);
    const result = await pickOrgCampCalendar("org-1", "cal-1", "Camp Cal");
    expect(result).toEqual({ success: false, error: "unauthorized" });
  });

  it("pickOrgCampCalendar returns failed when no connection exists", async () => {
    getOrgGoogleConnection.mockResolvedValue(null);
    const result = await pickOrgCampCalendar("org-1", "cal-1", "Camp Cal");
    expect(result).toEqual({ success: false, error: "failed" });
    expect(update).not.toHaveBeenCalled();
  });

  it("pickOrgCampCalendar returns failed when the DB update throws", async () => {
    const where = vi.fn().mockRejectedValue(new Error("db down"));
    const set = vi.fn().mockReturnValue({ where });
    update.mockReturnValue({ set });

    const result = await pickOrgCampCalendar("org-1", "cal-1", "Camp Cal");
    expect(result).toEqual({ success: false, error: "failed" });
  });

  it("listOrgWritableCalendars returns calendars from the org token", async () => {
    getValidOrgGoogleAccessToken.mockResolvedValue("tok");
    listCalendars.mockResolvedValue([{ id: "cal-1", summary: "Camp Cal" }]);
    const result = await listOrgWritableCalendars("org-1");
    expect(result).toEqual({ success: true, calendars: [{ id: "cal-1", summary: "Camp Cal" }] });
  });

  it("disconnectOrgGoogle deletes the connection", async () => {
    const result = await disconnectOrgGoogle("org-1");
    expect(deleteOrgGoogleConnection).toHaveBeenCalledWith("org-1");
    expect(result).toEqual({ success: true });
  });

  it("disconnectOrgGoogle returns failed when delete throws", async () => {
    deleteOrgGoogleConnection.mockRejectedValue(new Error("db down"));
    const result = await disconnectOrgGoogle("org-1");
    expect(result).toEqual({ success: false, error: "failed" });
  });
});
