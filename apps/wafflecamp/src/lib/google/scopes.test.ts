import { beforeEach, describe, expect, it, vi } from "vitest";

import { getGrantedScopes, hasAllScopes, hasScope, removeScopes, revokeAllScopes, revokeGoogleToken } from "./scopes";
import { getGoogleTokens } from "./tokens";

vi.mock("./tokens", () => ({
  getGoogleTokens: vi.fn(),
}));

const supabase = {
  from: vi.fn(),
};

describe("Google scope helpers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it("returns false and an empty list when a user has no tokens", async () => {
    vi.mocked(getGoogleTokens).mockResolvedValue(null);

    await expect(hasScope(supabase as never, "user-1", "calendar")).resolves.toBe(false);
    await expect(hasAllScopes(supabase as never, "user-1", ["calendar"])).resolves.toBe(false);
    await expect(getGrantedScopes(supabase as never, "user-1")).resolves.toEqual([]);
  });

  it("checks single and all-scope membership from stored granted scopes", async () => {
    vi.mocked(getGoogleTokens).mockResolvedValue({
      access_token: "token-1",
      granted_scopes: ["calendar", "contacts"],
    } as never);

    await expect(hasScope(supabase as never, "user-1", "calendar")).resolves.toBe(true);
    await expect(hasScope(supabase as never, "user-1", "drive")).resolves.toBe(false);
    await expect(hasAllScopes(supabase as never, "user-1", ["calendar", "contacts"])).resolves.toBe(true);
    await expect(hasAllScopes(supabase as never, "user-1", ["calendar", "drive"])).resolves.toBe(false);
    await expect(getGrantedScopes(supabase as never, "user-1")).resolves.toEqual(["calendar", "contacts"]);
  });

  it("removes selected scopes locally when at least one scope remains", async () => {
    const eq = vi.fn();
    const update = vi.fn(() => ({ eq }));
    supabase.from.mockReturnValue({ update });
    vi.mocked(getGoogleTokens).mockResolvedValue({
      access_token: "token-1",
      granted_scopes: ["calendar", "contacts", "profile"],
    } as never);

    await removeScopes(supabase as never, "user-1", ["contacts"]);

    expect(supabase.from).toHaveBeenCalledWith("admin_google_tokens");
    expect(update).toHaveBeenCalledWith({ granted_scopes: ["calendar", "profile"] });
    expect(eq).toHaveBeenCalledWith("user_id", "user-1");
  });

  it("fully revokes and deletes tokens when removing the final scope", async () => {
    const eq = vi.fn();
    const deleteMock = vi.fn(() => ({ eq }));
    supabase.from.mockReturnValue({ delete: deleteMock });
    vi.mocked(getGoogleTokens).mockResolvedValue({
      access_token: "token-1",
      granted_scopes: ["calendar"],
    } as never);
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);

    await removeScopes(supabase as never, "user-1", ["calendar"]);

    expect(fetchMock).toHaveBeenCalledWith(
      "https://oauth2.googleapis.com/revoke?token=token-1",
      expect.objectContaining({ method: "POST" }),
    );
    expect(deleteMock).toHaveBeenCalled();
    expect(eq).toHaveBeenCalledWith("user_id", "user-1");
  });

  it("does nothing when asked to revoke scopes for a user without tokens", async () => {
    vi.mocked(getGoogleTokens).mockResolvedValue(null);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await revokeAllScopes(supabase as never, "user-1");
    await removeScopes(supabase as never, "user-1", ["calendar"]);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it("returns the Google revoke response status", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false }));

    await expect(revokeGoogleToken("good-token")).resolves.toBe(true);
    await expect(revokeGoogleToken("bad-token")).resolves.toBe(false);
  });
});
