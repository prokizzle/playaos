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
    query: { orgGoogleConnections: { findFirst: (...a: unknown[]) => findFirst(...a) } },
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
  orgGoogleConnections: {
    id: "id",
    orgId: "org_id",
    credentialsVaultId: "credentials_vault_id",
    refreshToken: "refresh_token",
  },
  adminGoogleTokens: {
    id: "id",
    userId: "user_id",
    credentialsVaultId: "credentials_vault_id",
    refreshToken: "refresh_token",
  },
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("./config", () => ({ refreshAccessToken: (...a: unknown[]) => refreshAccessToken(...a) }));

import { GoogleAuthError } from "./errors";
import { getOrgGoogleCalendar, getOrgGoogleTokens, getValidOrgGoogleAccessToken } from "./tokens";

describe("org Google token helpers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("getOrgGoogleTokens returns null when no connection", async () => {
    findFirst.mockResolvedValue(undefined);
    expect(await getOrgGoogleTokens("org-1")).toBeNull();
  });

  it("getOrgGoogleTokens maps a plaintext (not-yet-migrated) connection row", async () => {
    findFirst.mockResolvedValue({
      credentialsVaultId: null,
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
    expect(getVaultSecret).not.toHaveBeenCalled();
  });

  it("getOrgGoogleTokens resolves secrets from Vault when migrated", async () => {
    findFirst.mockResolvedValue({
      credentialsVaultId: "v-1",
      accessToken: "",
      refreshToken: "",
      tokenExpiresAt: "2999-01-01T00:00:00.000Z",
      grantedScopes: ["s"],
    });
    getVaultSecret.mockResolvedValue({ access_token: "at_vault", refresh_token: "rt_vault" });
    expect(await getOrgGoogleTokens("org-1")).toEqual({
      access_token: "at_vault",
      refresh_token: "rt_vault",
      token_expires_at: "2999-01-01T00:00:00.000Z",
      granted_scopes: ["s"],
    });
    expect(getVaultSecret).toHaveBeenCalledWith("v-1", expect.anything());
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
      credentialsVaultId: null,
      accessToken: "fresh",
      refreshToken: "rt",
      tokenExpiresAt: "2999-01-01T00:00:00.000Z",
      grantedScopes: ["s"],
    });
    expect(await getValidOrgGoogleAccessToken("org-1")).toBe("fresh");
  });

  it("getValidOrgGoogleAccessToken refreshes, persists to Vault, and PRESERVES the refresh token when Google omits it", async () => {
    findFirst.mockResolvedValue({
      credentialsVaultId: null,
      accessToken: "stale",
      refreshToken: "rt",
      tokenExpiresAt: "2000-01-01T00:00:00.000Z",
      grantedScopes: ["s"],
      connectedByUserId: "user-9",
    });
    // Google omits refresh_token on silent refresh.
    refreshAccessToken.mockResolvedValue({ access_token: "newtok", expires_in: 3600 });
    // saveOrgGoogleConnection reads the existing row for the preserve step.
    txSelect.mockResolvedValue([{ id: "row-1", credentialsVaultId: null, refreshToken: "rt" }]);
    upsertVaultSecret.mockResolvedValue("v-new");

    expect(await getValidOrgGoogleAccessToken("org-1")).toBe("newtok");

    // The old refresh token must survive into the new Vault blob (no silent loss).
    expect(upsertVaultSecret).toHaveBeenCalledWith({ access_token: "newtok", refresh_token: "rt" }, expect.anything());
    // Plaintext secret columns are cleared; vault id is set.
    expect(txSet).toHaveBeenCalledWith(
      expect.objectContaining({ credentialsVaultId: "v-new", accessToken: "", refreshToken: "" }),
    );
  });
});
