import { addMinutes, subMinutes } from "date-fns";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  refreshAccessToken: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("./config", () => ({
  refreshAccessToken: mocks.refreshAccessToken,
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: mocks.logError,
}));

import { GoogleAuthError } from "./errors";
import {
  deleteGoogleTokens,
  getGoogleTokens,
  getValidGoogleAccessToken,
  hasGoogleTokens,
  upsertGoogleTokens,
} from "./tokens";

function createTokenTable(result: unknown) {
  const single = vi.fn(async () => result);
  const eq = vi.fn(() => ({ single }));
  const select = vi.fn(() => ({ eq }));
  const updateEq = vi.fn(async (): Promise<{ error: Error | null }> => ({ error: null }));
  const update = vi.fn(() => ({ eq: updateEq }));
  const deleteEq = vi.fn(async () => ({ error: null }));
  const deleteMock = vi.fn(() => ({ eq: deleteEq }));
  const upsert = vi.fn(async () => ({ error: null }));
  const from = vi.fn(() => ({ select, update, delete: deleteMock, upsert }));

  return { supabase: { from }, from, select, eq, single, update, updateEq, deleteMock, deleteEq, upsert };
}

describe("Google token storage helpers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns null when no token row exists", async () => {
    const { supabase } = createTokenTable({ data: null, error: null });

    await expect(getGoogleTokens(supabase as never, "user-1")).resolves.toBeNull();
    await expect(hasGoogleTokens(supabase as never, "user-1")).resolves.toBe(false);
  });

  it("returns stored tokens when a token row exists", async () => {
    const tokenRow = {
      access_token: "access",
      refresh_token: "refresh",
      token_expires_at: addMinutes(new Date(), 30).toISOString(),
      granted_scopes: ["calendar"],
    };
    const { supabase } = createTokenTable({ data: tokenRow, error: null });

    await expect(getGoogleTokens(supabase as never, "user-1")).resolves.toEqual(tokenRow);
    await expect(hasGoogleTokens(supabase as never, "user-1")).resolves.toBe(true);
  });

  it("upserts and deletes token records", async () => {
    const { supabase, upsert, deleteEq } = createTokenTable({ data: null, error: null });
    const expiresAt = new Date("2026-01-01T00:00:00.000Z");

    await upsertGoogleTokens(supabase as never, "user-1", {
      access_token: "access",
      refresh_token: "refresh",
      token_expires_at: expiresAt,
      granted_scopes: ["calendar"],
    });
    await deleteGoogleTokens(supabase as never, "user-1");

    expect(upsert).toHaveBeenCalledWith(
      {
        user_id: "user-1",
        access_token: "access",
        refresh_token: "refresh",
        token_expires_at: "2026-01-01T00:00:00.000Z",
        granted_scopes: ["calendar"],
      },
      { onConflict: "user_id" },
    );
    expect(deleteEq).toHaveBeenCalledWith("user_id", "user-1");
  });

  it("returns existing access token when it is not near expiry", async () => {
    const { supabase } = createTokenTable({
      data: {
        access_token: "still-valid",
        refresh_token: "refresh",
        token_expires_at: addMinutes(new Date(), 30).toISOString(),
        granted_scopes: ["calendar"],
      },
      error: null,
    });

    await expect(getValidGoogleAccessToken(supabase as never, "user-1")).resolves.toBe("still-valid");
    expect(mocks.refreshAccessToken).not.toHaveBeenCalled();
  });

  it("refreshes expired tokens and persists refreshed values", async () => {
    const { supabase, update, updateEq } = createTokenTable({
      data: {
        access_token: "expired",
        refresh_token: "old-refresh",
        token_expires_at: subMinutes(new Date(), 1).toISOString(),
        granted_scopes: ["calendar"],
      },
      error: null,
    });
    mocks.refreshAccessToken.mockResolvedValue({
      access_token: "fresh-access",
      refresh_token: "fresh-refresh",
      expires_in: 3600,
      token_type: "Bearer",
    });

    await expect(getValidGoogleAccessToken(supabase as never, "user-1")).resolves.toBe("fresh-access");

    expect(mocks.refreshAccessToken).toHaveBeenCalledWith("old-refresh");
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ access_token: "fresh-access", refresh_token: "fresh-refresh" }),
    );
    expect(updateEq).toHaveBeenCalledWith("user_id", "user-1");
  });

  it("logs persist failures but still returns the refreshed access token", async () => {
    const { supabase, updateEq } = createTokenTable({
      data: {
        access_token: "expired",
        refresh_token: "old-refresh",
        token_expires_at: subMinutes(new Date(), 1).toISOString(),
        granted_scopes: ["calendar"],
      },
      error: null,
    });
    updateEq.mockResolvedValue({ error: new Error("update failed") });
    mocks.refreshAccessToken.mockResolvedValue({
      access_token: "fresh-access",
      expires_in: 3600,
      token_type: "Bearer",
    });

    await expect(getValidGoogleAccessToken(supabase as never, "user-1")).resolves.toBe("fresh-access");
    expect(mocks.logError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ action: "getValidGoogleAccessToken" }),
    );
  });

  it("deletes invalid tokens when refresh fails with invalid_grant", async () => {
    const { supabase, deleteEq } = createTokenTable({
      data: {
        access_token: "expired",
        refresh_token: "revoked-refresh",
        token_expires_at: subMinutes(new Date(), 1).toISOString(),
        granted_scopes: ["calendar"],
      },
      error: null,
    });
    mocks.refreshAccessToken.mockRejectedValue(new GoogleAuthError("revoked", "INVALID_GRANT"));

    await expect(getValidGoogleAccessToken(supabase as never, "user-1")).rejects.toMatchObject({
      code: "INVALID_GRANT",
    });
    expect(deleteEq).toHaveBeenCalledWith("user_id", "user-1");
  });

  it("throws non-invalid_grant refresh failures without deleting tokens", async () => {
    const { supabase, deleteEq } = createTokenTable({
      data: {
        access_token: "expired",
        refresh_token: "refresh",
        token_expires_at: subMinutes(new Date(), 1).toISOString(),
        granted_scopes: ["calendar"],
      },
      error: null,
    });
    mocks.refreshAccessToken.mockRejectedValue(new GoogleAuthError("temporary", "REFRESH_FAILED"));

    await expect(getValidGoogleAccessToken(supabase as never, "user-1")).rejects.toMatchObject({
      code: "REFRESH_FAILED",
    });
    expect(deleteEq).not.toHaveBeenCalled();
  });

  it("throws when no tokens exist", async () => {
    const { supabase } = createTokenTable({ data: null, error: null });

    await expect(getValidGoogleAccessToken(supabase as never, "user-1")).rejects.toMatchObject({
      code: "NOT_CONNECTED",
    });
  });
});
