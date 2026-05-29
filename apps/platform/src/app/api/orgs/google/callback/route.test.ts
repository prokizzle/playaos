import { beforeEach, describe, expect, it, vi } from "vitest";

const verifyOrgGoogleState = vi.fn();
vi.mock("@/lib/google-oauth-state", () => ({
  verifyOrgGoogleState: (...a: unknown[]) => verifyOrgGoogleState(...a),
}));

const requirePlatformUser = vi.fn();
const requireOrgAccess = vi.fn();
vi.mock("@/lib/platform-auth", () => ({
  requirePlatformUser: (...a: unknown[]) => requirePlatformUser(...a),
  requireOrgAccess: (...a: unknown[]) => requireOrgAccess(...a),
}));

const exchangeCodeForTokens = vi.fn();
vi.mock("@playa-os/portal-data/google/config", () => ({
  exchangeCodeForTokens: (...a: unknown[]) => exchangeCodeForTokens(...a),
}));

const getOrgGoogleTokens = vi.fn();
const upsertOrgGoogleConnection = vi.fn();
vi.mock("@playa-os/portal-data/google/tokens", () => ({
  getOrgGoogleTokens: (...a: unknown[]) => getOrgGoogleTokens(...a),
  upsertOrgGoogleConnection: (...a: unknown[]) => upsertOrgGoogleConnection(...a),
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

import { GOOGLE_CALENDAR_SCOPES } from "@playa-os/portal-data/google/constants";

import { GET } from "./route";

function req(url: string) {
  return new Request(url) as unknown as import("next/server").NextRequest;
}

describe("platform google callback route", () => {
  beforeEach(() => {
    verifyOrgGoogleState.mockReset();
    exchangeCodeForTokens.mockReset();
    getOrgGoogleTokens.mockReset();
    upsertOrgGoogleConnection.mockReset();
    requirePlatformUser.mockReset();
    requireOrgAccess.mockReset();
    requirePlatformUser.mockResolvedValue({ id: "user-1" });
    requireOrgAccess.mockResolvedValue({ id: "org-1", name: "Org", slug: "org" });
  });

  it("redirects with error when state is invalid", async () => {
    verifyOrgGoogleState.mockReturnValue(null);
    const res = await GET(req("https://app.playaos.app/api/orgs/google/callback?code=c&state=bad"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/orgs?error=auth_failed");
  });

  it("redirects with error when Google denies", async () => {
    const res = await GET(req("https://app.playaos.app/api/orgs/google/callback?error=access_denied&state=s"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("error=auth_failed");
  });

  it("writes the org connection and redirects to success", async () => {
    verifyOrgGoogleState.mockReturnValue({ orgId: "org-1", connectedByUserId: "user-1" });
    exchangeCodeForTokens.mockResolvedValue({
      access_token: "at",
      refresh_token: "rt",
      expires_in: 3600,
      scope: "https://www.googleapis.com/auth/calendar",
    });
    getOrgGoogleTokens.mockResolvedValue(null);

    const res = await GET(req("https://app.playaos.app/api/orgs/google/callback?code=abc&state=ok"));

    expect(upsertOrgGoogleConnection).toHaveBeenCalledWith(
      "org-1",
      expect.objectContaining({ access_token: "at", refresh_token: "rt" }),
      "user-1",
    );
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/orgs/org-1/integrations?success=connected");
  });

  it("falls back to the full requested scope set when Google omits scope", async () => {
    verifyOrgGoogleState.mockReturnValue({ orgId: "org-1", connectedByUserId: "user-1" });
    exchangeCodeForTokens.mockResolvedValue({
      access_token: "at",
      refresh_token: "rt",
      expires_in: 3600,
    });
    getOrgGoogleTokens.mockResolvedValue(null);

    await GET(req("https://app.playaos.app/api/orgs/google/callback?code=abc&state=ok"));

    expect(upsertOrgGoogleConnection).toHaveBeenCalledWith(
      "org-1",
      expect.objectContaining({ granted_scopes: [...GOOGLE_CALENDAR_SCOPES] }),
      "user-1",
    );
  });

  it("redirects to unauthorized and does not write when the user lacks org access", async () => {
    verifyOrgGoogleState.mockReturnValue({ orgId: "org-1", connectedByUserId: "user-1" });
    requireOrgAccess.mockResolvedValue(null);

    const res = await GET(req("https://app.playaos.app/api/orgs/google/callback?code=abc&state=ok"));

    expect(exchangeCodeForTokens).not.toHaveBeenCalled();
    expect(upsertOrgGoogleConnection).not.toHaveBeenCalled();
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/orgs/org-1/integrations?error=unauthorized");
  });

  it("redirects with error when no refresh token is available", async () => {
    verifyOrgGoogleState.mockReturnValue({ orgId: "org-1", connectedByUserId: "user-1" });
    exchangeCodeForTokens.mockResolvedValue({
      access_token: "at",
      expires_in: 3600,
      scope: "https://www.googleapis.com/auth/calendar",
    });
    getOrgGoogleTokens.mockResolvedValue(null);

    const res = await GET(req("https://app.playaos.app/api/orgs/google/callback?code=abc&state=ok"));

    expect(upsertOrgGoogleConnection).not.toHaveBeenCalled();
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/orgs/org-1/integrations?error=auth_failed");
  });

  it("passes an empty refresh token (not the existing one) when Google omits it on re-consent", async () => {
    // Preservation is now atomic in the SQL conflict-set (COALESCE/NULLIF), so the
    // route must NOT pre-resolve the existing token — it would reintroduce the
    // read-modify-write clobber race. Passing "" lets the DB keep the live value.
    verifyOrgGoogleState.mockReturnValue({ orgId: "org-1", connectedByUserId: "user-1" });
    exchangeCodeForTokens.mockResolvedValue({
      access_token: "at",
      expires_in: 3600,
      scope: "https://www.googleapis.com/auth/calendar",
    });
    getOrgGoogleTokens.mockResolvedValue({
      access_token: "old-at",
      refresh_token: "existing-rt",
      token_expires_at: "2999-01-01T00:00:00.000Z",
      granted_scopes: ["s"],
    });

    const res = await GET(req("https://app.playaos.app/api/orgs/google/callback?code=abc&state=ok"));

    expect(upsertOrgGoogleConnection).toHaveBeenCalledWith(
      "org-1",
      expect.objectContaining({ access_token: "at", refresh_token: "" }),
      "user-1",
    );
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/orgs/org-1/integrations?success=connected");
  });
});
