import { beforeEach, describe, expect, it, vi } from "vitest";

const findFirst = vi.fn();
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { query: { appConfig: { findFirst: (...a: unknown[]) => findFirst(...a) } } },
}));
vi.mock("@playa-os/db/schema", () => ({ appConfig: { orgId: "org_id" } }));

const getOrgGoogleCalendar = vi.fn();
const getValidOrgGoogleAccessToken = vi.fn();
const getValidGoogleAccessToken = vi.fn();
vi.mock("./tokens", () => ({
  getOrgGoogleCalendar: (...a: unknown[]) => getOrgGoogleCalendar(...a),
  getValidOrgGoogleAccessToken: (...a: unknown[]) => getValidOrgGoogleAccessToken(...a),
  getValidGoogleAccessToken: (...a: unknown[]) => getValidGoogleAccessToken(...a),
}));

const hasAllScopes = vi.fn();
vi.mock("./scopes", () => ({
  hasAllScopes: (...a: unknown[]) => hasAllScopes(...a),
}));

import { resolveCampCalendarAccess, resolveCampCalendarSelection } from "./camp-calendar";

describe("resolveCampCalendarSelection (token-free)", () => {
  beforeEach(() => {
    findFirst.mockReset();
    getOrgGoogleCalendar.mockReset();
    getValidOrgGoogleAccessToken.mockReset();
    getValidGoogleAccessToken.mockReset();
  });

  it("returns the org source without fetching any token when the org has a calendar", async () => {
    getOrgGoogleCalendar.mockResolvedValue({ calendarId: "org-cal", calendarName: "Org Cal" });

    const result = await resolveCampCalendarSelection("org-1");

    expect(result).toEqual({ source: "org", calendar: { id: "org-cal", name: "Org Cal" } });
    expect(getValidOrgGoogleAccessToken).not.toHaveBeenCalled();
    expect(getValidGoogleAccessToken).not.toHaveBeenCalled();
  });

  it("falls back to legacy when the org connection has no calendar — no token fetch", async () => {
    getOrgGoogleCalendar.mockResolvedValue({ calendarId: null, calendarName: null });
    findFirst.mockResolvedValue({ campGoogleCalendarId: "legacy-cal", campGoogleCalendarName: "Legacy" });

    const result = await resolveCampCalendarSelection("org-1");

    expect(result).toEqual({ source: "legacy", calendar: { id: "legacy-cal", name: "Legacy" } });
    expect(getValidOrgGoogleAccessToken).not.toHaveBeenCalled();
    expect(getValidGoogleAccessToken).not.toHaveBeenCalled();
  });

  it("returns the legacy source without fetching any token", async () => {
    getOrgGoogleCalendar.mockResolvedValue(null);
    findFirst.mockResolvedValue({ campGoogleCalendarId: "legacy-cal", campGoogleCalendarName: "Legacy" });

    const result = await resolveCampCalendarSelection("org-1");

    expect(result).toEqual({ source: "legacy", calendar: { id: "legacy-cal", name: "Legacy" } });
    expect(getValidOrgGoogleAccessToken).not.toHaveBeenCalled();
    expect(getValidGoogleAccessToken).not.toHaveBeenCalled();
  });

  it("returns null when neither org connection nor legacy config is configured", async () => {
    getOrgGoogleCalendar.mockResolvedValue(null);
    findFirst.mockResolvedValue({ campGoogleCalendarId: null, campGoogleCalendarName: null });

    expect(await resolveCampCalendarSelection("org-1")).toBeNull();
    expect(getValidOrgGoogleAccessToken).not.toHaveBeenCalled();
    expect(getValidGoogleAccessToken).not.toHaveBeenCalled();
  });
});

describe("resolveCampCalendarAccess", () => {
  beforeEach(() => {
    findFirst.mockReset();
    getOrgGoogleCalendar.mockReset();
    getValidOrgGoogleAccessToken.mockReset();
    getValidGoogleAccessToken.mockReset();
    hasAllScopes.mockReset();
    hasAllScopes.mockResolvedValue(true);
  });

  it("uses the org connection when present with a calendar — no admin scope check", async () => {
    getOrgGoogleCalendar.mockResolvedValue({ calendarId: "org-cal", calendarName: "Org Cal" });
    getValidOrgGoogleAccessToken.mockResolvedValue("org-token");

    const result = await resolveCampCalendarAccess("org-1", "user-1");

    expect(result).toEqual({
      source: "org",
      calendar: { id: "org-cal", name: "Org Cal" },
      accessToken: "org-token",
    });
    expect(getValidGoogleAccessToken).not.toHaveBeenCalled();
    expect(hasAllScopes).not.toHaveBeenCalled();
  });

  it("falls back to app_config + admin token when no org connection", async () => {
    getOrgGoogleCalendar.mockResolvedValue(null);
    findFirst.mockResolvedValue({ campGoogleCalendarId: "legacy-cal", campGoogleCalendarName: "Legacy" });
    getValidGoogleAccessToken.mockResolvedValue("admin-token");

    const result = await resolveCampCalendarAccess("org-1", "user-1");

    expect(result).toEqual({
      source: "legacy",
      calendar: { id: "legacy-cal", name: "Legacy" },
      accessToken: "admin-token",
    });
  });

  it("returns null when neither org connection nor legacy config is configured", async () => {
    getOrgGoogleCalendar.mockResolvedValue(null);
    findFirst.mockResolvedValue({ campGoogleCalendarId: null, campGoogleCalendarName: null });

    expect(await resolveCampCalendarAccess("org-1", "user-1")).toBeNull();
  });

  it("falls back to legacy when org connection exists but has no calendar chosen", async () => {
    getOrgGoogleCalendar.mockResolvedValue({ calendarId: null, calendarName: null });
    findFirst.mockResolvedValue({ campGoogleCalendarId: "legacy-cal", campGoogleCalendarName: "Legacy" });
    getValidGoogleAccessToken.mockResolvedValue("admin-token");

    const result = await resolveCampCalendarAccess("org-1", "user-1");
    expect(result?.source).toBe("legacy");
  });

  it("returns null on the legacy path when the admin lacks calendar scopes — token not fetched", async () => {
    getOrgGoogleCalendar.mockResolvedValue(null);
    findFirst.mockResolvedValue({ campGoogleCalendarId: "legacy-cal", campGoogleCalendarName: "Legacy" });
    hasAllScopes.mockResolvedValue(false);

    const result = await resolveCampCalendarAccess("org-1", "user-1");

    expect(result).toBeNull();
    expect(getValidGoogleAccessToken).not.toHaveBeenCalled();
  });

  it("defaults the calendar name when the org connection has none", async () => {
    getOrgGoogleCalendar.mockResolvedValue({ calendarId: "org-cal", calendarName: null });
    getValidOrgGoogleAccessToken.mockResolvedValue("org-token");
    const result = await resolveCampCalendarAccess("org-1", "user-1");
    expect(result?.calendar).toEqual({ id: "org-cal", name: "Camp Calendar" });
  });
});
