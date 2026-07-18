import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  findFirst,
  txSelect,
  txSet,
  txUpdateWhere,
  txInsertValues,
  del,
  refreshAccessToken,
  getVaultSecret,
  upsertVaultSecret,
} = vi.hoisted(() => ({
  findFirst: vi.fn(),
  txSelect: vi.fn(),
  txSet: vi.fn(),
  txUpdateWhere: vi.fn().mockResolvedValue(undefined),
  txInsertValues: vi.fn().mockResolvedValue(undefined),
  del: vi.fn(),
  refreshAccessToken: vi.fn(),
  getVaultSecret: vi.fn(),
  upsertVaultSecret: vi.fn(),
}));

vi.mock("@playa-os/db", () => ({ getVaultSecret, upsertVaultSecret }));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: { adminGoogleTokens: { findFirst: (...a: unknown[]) => findFirst(...a) } },
    delete: (...a: unknown[]) => del(...a),
    transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        select: () => ({ from: () => ({ where: () => ({ for: () => ({ limit: () => txSelect() }) }) }) }),
        update: () => ({
          set: (...a: unknown[]) => {
            txSet(...a);
            return { where: (...w: unknown[]) => txUpdateWhere(...w) };
          },
        }),
        insert: () => ({ values: (...a: unknown[]) => txInsertValues(...a) }),
      };
      return fn(tx);
    },
  },
}));
vi.mock("@playa-os/db/schema", () => ({
  adminGoogleTokens: {
    id: "id",
    userId: "user_id",
    credentialsVaultId: "credentials_vault_id",
    refreshToken: "refresh_token",
  },
  orgGoogleConnections: {
    id: "id",
    orgId: "org_id",
    credentialsVaultId: "credentials_vault_id",
    refreshToken: "refresh_token",
  },
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("./config", () => ({ refreshAccessToken: (...a: unknown[]) => refreshAccessToken(...a) }));

import { GoogleAuthError } from "./errors";
import { getGoogleTokens, getValidGoogleAccessToken } from "./tokens";

describe("admin Google token helpers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("getGoogleTokens returns null when no row", async () => {
    findFirst.mockResolvedValue(undefined);
    expect(await getGoogleTokens("u-1")).toBeNull();
  });

  it("getGoogleTokens resolves secrets from Vault when migrated", async () => {
    findFirst.mockResolvedValue({
      credentialsVaultId: "v-1",
      accessToken: "",
      refreshToken: "",
      tokenExpiresAt: "2999-01-01T00:00:00.000Z",
      grantedScopes: ["s"],
    });
    getVaultSecret.mockResolvedValue({ access_token: "at_v", refresh_token: "rt_v" });
    expect(await getGoogleTokens("u-1")).toEqual({
      access_token: "at_v",
      refresh_token: "rt_v",
      token_expires_at: "2999-01-01T00:00:00.000Z",
      granted_scopes: ["s"],
    });
  });

  it("getValidGoogleAccessToken returns token when not expired", async () => {
    findFirst.mockResolvedValue({
      orgId: "org-1",
      credentialsVaultId: null,
      accessToken: "fresh",
      refreshToken: "rt",
      tokenExpiresAt: "2999-01-01T00:00:00.000Z",
      grantedScopes: ["s"],
    });
    expect(await getValidGoogleAccessToken("u-1")).toBe("fresh");
  });

  it("getValidGoogleAccessToken refreshes, persists to Vault, and PRESERVES the refresh token when Google omits it", async () => {
    findFirst.mockResolvedValue({
      orgId: "org-1",
      credentialsVaultId: null,
      accessToken: "stale",
      refreshToken: "rt",
      tokenExpiresAt: "2000-01-01T00:00:00.000Z",
      grantedScopes: ["s"],
    });
    // Google omits refresh_token on silent refresh.
    refreshAccessToken.mockResolvedValue({ access_token: "newtok", expires_in: 3600 });
    txSelect.mockResolvedValue([{ id: "r-1", credentialsVaultId: null, refreshToken: "rt" }]);
    upsertVaultSecret.mockResolvedValue("v-new");

    expect(await getValidGoogleAccessToken("u-1")).toBe("newtok");

    // The old refresh token must survive into the new Vault blob (no silent loss).
    expect(upsertVaultSecret).toHaveBeenCalledWith({ access_token: "newtok", refresh_token: "rt" }, expect.anything());
    expect(txSet).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: "org-1", credentialsVaultId: "v-new", accessToken: "", refreshToken: "" }),
    );
  });

  it("getValidGoogleAccessToken deletes stale tokens on INVALID_GRANT", async () => {
    findFirst.mockResolvedValue({
      orgId: "org-1",
      credentialsVaultId: null,
      accessToken: "stale",
      refreshToken: "rt",
      tokenExpiresAt: "2000-01-01T00:00:00.000Z",
      grantedScopes: ["s"],
    });
    refreshAccessToken.mockRejectedValue(new GoogleAuthError("revoked", "INVALID_GRANT"));
    const where = vi.fn().mockResolvedValue(undefined);
    del.mockReturnValue({ where });

    await expect(getValidGoogleAccessToken("u-1")).rejects.toBeInstanceOf(GoogleAuthError);
    expect(del).toHaveBeenCalled();
  });
});
