import { beforeEach, describe, expect, it, vi } from "vitest";

const { getVaultSecret, upsertVaultSecret, txSelect, txSet, txUpdateWhere, txInsertValues } = vi.hoisted(() => ({
  getVaultSecret: vi.fn(),
  upsertVaultSecret: vi.fn(),
  txSelect: vi.fn(),
  txSet: vi.fn(),
  txUpdateWhere: vi.fn().mockResolvedValue(undefined),
  txInsertValues: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@playa-os/db", () => ({ getVaultSecret, upsertVaultSecret, deleteVaultSecret: vi.fn() }));
vi.mock("@playa-os/db/schema", () => ({
  adminGoogleTokens: {
    id: "id",
    userId: "user_id",
    credentialsVaultId: "credentials_vault_id",
    refreshToken: "refresh_token",
    tokenExpiresAt: "token_expires_at",
    grantedScopes: "granted_scopes",
  },
  orgGoogleConnections: {
    id: "id",
    orgId: "org_id",
    credentialsVaultId: "credentials_vault_id",
    refreshToken: "refresh_token",
  },
}));
vi.mock("drizzle-orm", () => ({ eq: vi.fn() }));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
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

import { resolveGoogleTokens, saveAdminGoogleTokens } from "./credentials";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("resolveGoogleTokens", () => {
  const base = { tokenExpiresAt: "2999-01-01T00:00:00.000Z", grantedScopes: ["s"] };

  it("reads access/refresh from Vault when credentialsVaultId is set; expiry+scopes from the row", async () => {
    getVaultSecret.mockResolvedValue({ access_token: "at_v", refresh_token: "rt_v" });
    const rec = await resolveGoogleTokens({ credentialsVaultId: "v-1", accessToken: "", refreshToken: "", ...base });
    expect(rec).toEqual({
      access_token: "at_v",
      refresh_token: "rt_v",
      token_expires_at: "2999-01-01T00:00:00.000Z",
      granted_scopes: ["s"],
    });
    expect(getVaultSecret).toHaveBeenCalledWith("v-1", expect.anything());
  });

  it("falls back to plaintext columns when there is no vault id", async () => {
    const rec = await resolveGoogleTokens({
      credentialsVaultId: null,
      accessToken: "at_p",
      refreshToken: "rt_p",
      ...base,
    });
    expect(rec).toMatchObject({ access_token: "at_p", refresh_token: "rt_p" });
    expect(getVaultSecret).not.toHaveBeenCalled();
  });

  it("throws when a migrated row's vault secret is missing (never blanks tokens)", async () => {
    getVaultSecret.mockResolvedValue(null);
    await expect(
      resolveGoogleTokens({ credentialsVaultId: "v-1", accessToken: "at_p", refreshToken: "rt_p", ...base }),
    ).rejects.toThrow(/missing/);
  });
});

describe("saveAdminGoogleTokens", () => {
  const input = {
    userId: "u-1",
    orgId: "org-1",
    accessToken: "new_at",
    tokenExpiresAt: "2999-01-01T00:00:00.000Z",
    grantedScopes: ["s"],
  };

  it("uses the incoming refresh token when non-empty", async () => {
    txSelect.mockResolvedValue([{ id: "r-1", credentialsVaultId: "v-1", refreshToken: "" }]);
    upsertVaultSecret.mockResolvedValue("v-1");

    await saveAdminGoogleTokens({ ...input, refreshToken: "new_rt" });

    expect(upsertVaultSecret).toHaveBeenCalledWith(
      { access_token: "new_at", refresh_token: "new_rt" },
      expect.objectContaining({ existingId: "v-1" }),
    );
    expect(txSet).toHaveBeenCalledWith(
      expect.objectContaining({ accessToken: "", refreshToken: "", credentialsVaultId: "v-1" }),
    );
  });

  it("preserves the existing plaintext refresh token when the incoming one is empty", async () => {
    txSelect.mockResolvedValue([{ id: "r-1", credentialsVaultId: null, refreshToken: "old_rt" }]);
    upsertVaultSecret.mockResolvedValue("v-new");

    await saveAdminGoogleTokens({ ...input, refreshToken: "" });

    expect(upsertVaultSecret).toHaveBeenCalledWith(
      { access_token: "new_at", refresh_token: "old_rt" },
      expect.anything(),
    );
  });

  it("preserves the existing Vault refresh token when the incoming one is empty", async () => {
    txSelect.mockResolvedValue([{ id: "r-1", credentialsVaultId: "v-1", refreshToken: "" }]);
    getVaultSecret.mockResolvedValue({ access_token: "old_at", refresh_token: "vault_rt" });
    upsertVaultSecret.mockResolvedValue("v-1");

    await saveAdminGoogleTokens({ ...input, refreshToken: "" });

    expect(getVaultSecret).toHaveBeenCalledWith("v-1", expect.anything());
    expect(upsertVaultSecret).toHaveBeenCalledWith(
      { access_token: "new_at", refresh_token: "vault_rt" },
      expect.anything(),
    );
  });

  it("inserts a new row when none exists", async () => {
    txSelect.mockResolvedValue([]);
    upsertVaultSecret.mockResolvedValue("v-new");

    await saveAdminGoogleTokens({ ...input, refreshToken: "new_rt" });

    expect(txInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "u-1",
        orgId: "org-1",
        credentialsVaultId: "v-new",
        accessToken: "",
        refreshToken: "",
      }),
    );
    expect(txSet).not.toHaveBeenCalled();
  });

  it("skips the write when expectedTokenExpiresAt no longer matches under the row lock", async () => {
    txSelect.mockResolvedValue([
      {
        id: "r-1",
        credentialsVaultId: "v-1",
        refreshToken: "",
        tokenExpiresAt: "2999-06-01T00:00:00.000Z",
      },
    ]);

    const saved = await saveAdminGoogleTokens({
      ...input,
      refreshToken: "new_rt",
      expectedTokenExpiresAt: "2999-01-01T00:00:00.000Z",
    });

    expect(saved).toBe(false);
    expect(upsertVaultSecret).not.toHaveBeenCalled();
    expect(txSet).not.toHaveBeenCalled();
  });

  it("writes when expectedTokenExpiresAt matches the locked row", async () => {
    txSelect.mockResolvedValue([
      {
        id: "r-1",
        credentialsVaultId: "v-1",
        refreshToken: "",
        tokenExpiresAt: "2999-01-01T00:00:00.000Z",
      },
    ]);
    upsertVaultSecret.mockResolvedValue("v-1");

    const saved = await saveAdminGoogleTokens({
      ...input,
      refreshToken: "new_rt",
      expectedTokenExpiresAt: "2999-01-01T00:00:00.000Z",
    });

    expect(saved).toBe(true);
    expect(upsertVaultSecret).toHaveBeenCalledOnce();
    expect(txSet).toHaveBeenCalledOnce();
  });

  it("skips the write when grantedScopes changed since the caller's snapshot (removeScopes raced)", async () => {
    txSelect.mockResolvedValue([
      {
        id: "r-1",
        credentialsVaultId: "v-1",
        refreshToken: "",
        tokenExpiresAt: "2999-01-01T00:00:00.000Z",
        // removeScopes rewrote scopes without touching tokenExpiresAt
        grantedScopes: ["calendar"],
      },
    ]);
    upsertVaultSecret.mockResolvedValue("v-1");

    const saved = await saveAdminGoogleTokens({
      ...input,
      refreshToken: "new_rt",
      expectedTokenExpiresAt: "2999-01-01T00:00:00.000Z",
      expectedGrantedScopes: ["calendar", "email"],
    });

    expect(saved).toBe(false);
    expect(upsertVaultSecret).not.toHaveBeenCalled();
    expect(txSet).not.toHaveBeenCalled();
  });

  it("writes when the scope snapshot matches (order-insensitive)", async () => {
    txSelect.mockResolvedValue([
      {
        id: "r-1",
        credentialsVaultId: "v-1",
        refreshToken: "",
        tokenExpiresAt: "2999-01-01T00:00:00.000Z",
        grantedScopes: ["email", "calendar"],
      },
    ]);
    upsertVaultSecret.mockResolvedValue("v-1");

    const saved = await saveAdminGoogleTokens({
      ...input,
      refreshToken: "new_rt",
      grantedScopes: ["email", "calendar"],
      expectedTokenExpiresAt: "2999-01-01T00:00:00.000Z",
      expectedGrantedScopes: ["calendar", "email"],
    });

    expect(saved).toBe(true);
    expect(txSet).toHaveBeenCalledOnce();
  });
});
