import { beforeEach, describe, expect, it, vi } from "vitest";

const { findFirst, insert, update, del, refreshAccessToken } = vi.hoisted(() => ({
  findFirst: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
  del: vi.fn(),
  refreshAccessToken: vi.fn(),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: { orgGoogleConnections: { findFirst: (...a: unknown[]) => findFirst(...a) } },
    insert: (...a: unknown[]) => insert(...a),
    update: (...a: unknown[]) => update(...a),
    delete: (...a: unknown[]) => del(...a),
  },
}));
vi.mock("@playa-os/db/schema", () => ({ orgGoogleConnections: { orgId: "org_id" } }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

vi.mock("./config", () => ({ refreshAccessToken: (...a: unknown[]) => refreshAccessToken(...a) }));

import { GoogleAuthError } from "./errors";
import { getOrgGoogleCalendar, getOrgGoogleTokens, getValidOrgGoogleAccessToken } from "./tokens";

describe("org Google token helpers", () => {
  beforeEach(() => {
    findFirst.mockReset();
    insert.mockReset();
    update.mockReset();
    del.mockReset();
    refreshAccessToken.mockReset();
  });

  it("getOrgGoogleTokens returns null when no connection", async () => {
    findFirst.mockResolvedValue(undefined);
    expect(await getOrgGoogleTokens("org-1")).toBeNull();
  });

  it("getOrgGoogleTokens maps a connection row", async () => {
    findFirst.mockResolvedValue({
      accessToken: "at",
      refreshToken: "rt",
      tokenExpiresAt: "2999-01-01T00:00:00.000Z",
      grantedScopes: ["s"],
    });
    expect(await getOrgGoogleTokens("org-1")).toEqual({
      access_token: "at",
      refresh_token: "rt",
      token_expires_at: "2999-01-01T00:00:00.000Z",
      granted_scopes: ["s"],
    });
  });

  it("getOrgGoogleCalendar returns null when no connection", async () => {
    findFirst.mockResolvedValue(undefined);
    expect(await getOrgGoogleCalendar("org-1")).toBeNull();
  });

  it("getOrgGoogleCalendar returns only the chosen calendar (no token columns)", async () => {
    findFirst.mockResolvedValue({ calendarId: "cal-1", calendarName: "Camp" });
    expect(await getOrgGoogleCalendar("org-1")).toEqual({ calendarId: "cal-1", calendarName: "Camp" });
  });

  it("getValidOrgGoogleAccessToken throws NOT_CONNECTED when no connection", async () => {
    findFirst.mockResolvedValue(undefined);
    await expect(getValidOrgGoogleAccessToken("org-1")).rejects.toBeInstanceOf(GoogleAuthError);
  });

  it("getValidOrgGoogleAccessToken returns token when not expired", async () => {
    findFirst.mockResolvedValue({
      accessToken: "fresh",
      refreshToken: "rt",
      tokenExpiresAt: "2999-01-01T00:00:00.000Z",
      grantedScopes: ["s"],
    });
    expect(await getValidOrgGoogleAccessToken("org-1")).toBe("fresh");
  });

  it("getValidOrgGoogleAccessToken refreshes + persists when expired", async () => {
    findFirst.mockResolvedValue({
      accessToken: "stale",
      refreshToken: "rt",
      tokenExpiresAt: "2000-01-01T00:00:00.000Z",
      grantedScopes: ["s"],
    });
    refreshAccessToken.mockResolvedValue({ access_token: "newtok", expires_in: 3600 });
    const where = vi.fn().mockResolvedValue(undefined);
    const set = vi.fn().mockReturnValue({ where });
    update.mockReturnValue({ set });

    expect(await getValidOrgGoogleAccessToken("org-1")).toBe("newtok");
    expect(set).toHaveBeenCalledWith(expect.objectContaining({ accessToken: "newtok" }));
  });
});
