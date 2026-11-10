import type { User } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AuthError } from "@/lib/errors/errors";
import { requireAuth } from "@/lib/errors/helpers";

import { getSignedGoogleAuthUrl } from "./actions";
import * as oauthState from "./oauth-state";

vi.mock("@/lib/errors/helpers", () => ({
  requireAuth: vi.fn(),
}));

vi.mock("./oauth-state", () => ({
  buildSignedGoogleAuthUrl: vi.fn(),
}));

// The wrapper is a thin Result-returning auth shim around buildSignedGoogleAuthUrl.
// Detailed input-propagation coverage lives in oauth-state.test.ts; here we
// only verify the auth integration points (success path forwards user.id,
// failure path returns a typed Result error).
const AUTH_USER: User = {
  id: "user-abc",
  app_metadata: {},
  user_metadata: {},
  aud: "authenticated",
  created_at: "2026-01-01T00:00:00Z",
};

describe("getSignedGoogleAuthUrl", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("calls requireAuth and forwards user.id to buildSignedGoogleAuthUrl", async () => {
    vi.mocked(requireAuth).mockResolvedValue(AUTH_USER);
    vi.mocked(oauthState.buildSignedGoogleAuthUrl).mockReturnValue("https://accounts.google.com/auth-url");

    const result = await getSignedGoogleAuthUrl({
      scopes: ["https://www.googleapis.com/auth/calendar"],
      returnUrl: "/admin/settings/scheduling",
      includeGrantedScopes: true,
    });

    expect(requireAuth).toHaveBeenCalled();
    expect(oauthState.buildSignedGoogleAuthUrl).toHaveBeenCalledWith("user-abc", {
      scopes: ["https://www.googleapis.com/auth/calendar"],
      returnUrl: "/admin/settings/scheduling",
      includeGrantedScopes: true,
    });
    expect(result).toEqual({ success: true, data: "https://accounts.google.com/auth-url" });
  });

  it("returns an error result when requireAuth rejects, without calling buildSignedGoogleAuthUrl", async () => {
    vi.mocked(requireAuth).mockRejectedValue(new AuthError("Unauthorized"));

    const result = await getSignedGoogleAuthUrl({
      scopes: ["https://www.googleapis.com/auth/calendar"],
      returnUrl: "/admin/settings/scheduling",
    });

    expect(result).toEqual({ success: false, error: "Unauthorized", code: "AUTH_REQUIRED" });
    expect(oauthState.buildSignedGoogleAuthUrl).not.toHaveBeenCalled();
  });
});
