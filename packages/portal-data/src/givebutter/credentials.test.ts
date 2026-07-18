import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  getVaultSecret,
  upsertVaultSecret,
  deleteVaultSecret,
  gbFindFirst,
  txSelect,
  txSet,
  txUpdateWhere,
  txInsertValues,
  txDeleteWhere,
} = vi.hoisted(() => ({
  getVaultSecret: vi.fn(),
  upsertVaultSecret: vi.fn(),
  deleteVaultSecret: vi.fn(),
  gbFindFirst: vi.fn(),
  txSelect: vi.fn(),
  txSet: vi.fn(),
  txUpdateWhere: vi.fn().mockResolvedValue(undefined),
  txInsertValues: vi.fn().mockResolvedValue(undefined),
  txDeleteWhere: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@playa-os/db", () => ({ getVaultSecret, upsertVaultSecret, deleteVaultSecret }));
vi.mock("@playa-os/db/schema", () => ({
  givebutterIntegrations: {
    id: "id",
    orgId: "orgId",
    credentialsVaultId: "credentialsVaultId",
    apiKey: "apiKey",
    webhookSecret: "webhookSecret",
    isActive: "isActive",
  },
}));
vi.mock("drizzle-orm", () => ({ eq: vi.fn() }));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: { givebutterIntegrations: { findFirst: (...a: unknown[]) => gbFindFirst(...a) } },
    transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        select: () => ({ from: () => ({ where: () => ({ limit: () => txSelect() }) }) }),
        update: () => ({
          set: (...a: unknown[]) => {
            txSet(...a);
            return { where: (...w: unknown[]) => txUpdateWhere(...w) };
          },
        }),
        insert: () => ({ values: (...a: unknown[]) => txInsertValues(...a) }),
        delete: () => ({ where: (...w: unknown[]) => txDeleteWhere(...w) }),
      };
      return fn(tx);
    },
  },
}));

import {
  disconnectGivebutterCredentials,
  getGivebutterSecrets,
  resolveGivebutterSecrets,
  saveGivebutterCredentials,
} from "./credentials";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("resolveGivebutterSecrets", () => {
  it("reads the {apiKey, webhookSecret} blob from Vault when credentialsVaultId is set", async () => {
    getVaultSecret.mockResolvedValue({ apiKey: "k_vault", webhookSecret: "s_vault" });
    const secrets = await resolveGivebutterSecrets({ credentialsVaultId: "v-1", apiKey: "", webhookSecret: "" });
    expect(secrets).toEqual({ apiKey: "k_vault", webhookSecret: "s_vault" });
    expect(getVaultSecret).toHaveBeenCalledWith("v-1", expect.anything());
  });

  it("falls back to plaintext columns when there is no vault id", async () => {
    const secrets = await resolveGivebutterSecrets({
      credentialsVaultId: null,
      apiKey: "k_plain",
      webhookSecret: "s_plain",
    });
    expect(secrets).toEqual({ apiKey: "k_plain", webhookSecret: "s_plain" });
    expect(getVaultSecret).not.toHaveBeenCalled();
  });

  it("falls back to plaintext columns when the vault secret is missing", async () => {
    getVaultSecret.mockResolvedValue(null);
    const secrets = await resolveGivebutterSecrets({
      credentialsVaultId: "v-1",
      apiKey: "k_plain",
      webhookSecret: "s_plain",
    });
    expect(secrets).toEqual({ apiKey: "k_plain", webhookSecret: "s_plain" });
  });
});

describe("getGivebutterSecrets", () => {
  it("returns null when there is no integration row", async () => {
    gbFindFirst.mockResolvedValue(undefined);
    await expect(getGivebutterSecrets("org-1")).resolves.toBeNull();
  });

  it("returns null when the integration is inactive", async () => {
    gbFindFirst.mockResolvedValue({ credentialsVaultId: "v-1", apiKey: "", webhookSecret: "", isActive: false });
    await expect(getGivebutterSecrets("org-1")).resolves.toBeNull();
    expect(getVaultSecret).not.toHaveBeenCalled();
  });

  it("resolves the active integration's secrets from Vault", async () => {
    gbFindFirst.mockResolvedValue({ credentialsVaultId: "v-1", apiKey: "", webhookSecret: "", isActive: true });
    getVaultSecret.mockResolvedValue({ apiKey: "k", webhookSecret: "s" });
    await expect(getGivebutterSecrets("org-1")).resolves.toEqual({ apiKey: "k", webhookSecret: "s" });
  });
});

describe("saveGivebutterCredentials", () => {
  it("creates a Vault secret and inserts a new row when none exists", async () => {
    txSelect.mockResolvedValue([]);
    upsertVaultSecret.mockResolvedValue("new-vault");

    await saveGivebutterCredentials({
      orgId: "org-1",
      apiKey: "gb-key",
      webhookSecret: "whsec",
      widgetAccountId: "acct-1",
      webhookId: "wh-1",
    });

    expect(upsertVaultSecret).toHaveBeenCalledWith(
      { apiKey: "gb-key", webhookSecret: "whsec" },
      expect.objectContaining({ existingId: undefined }),
    );
    expect(txInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: "org-1",
        credentialsVaultId: "new-vault",
        apiKey: "",
        webhookSecret: "",
        widgetAccountId: "acct-1",
        webhookId: "wh-1",
        isActive: true,
      }),
    );
    expect(txSet).not.toHaveBeenCalled();
  });

  it("reuses the existing secret id and clears the plaintext columns on update", async () => {
    txSelect.mockResolvedValue([{ id: "row-1", credentialsVaultId: "old-vault" }]);
    upsertVaultSecret.mockResolvedValue("old-vault");

    await saveGivebutterCredentials({
      orgId: "org-1",
      apiKey: "gb-key",
      webhookSecret: "whsec",
      widgetAccountId: "acct-1",
      webhookId: "wh-1",
    });

    expect(upsertVaultSecret).toHaveBeenCalledWith(
      { apiKey: "gb-key", webhookSecret: "whsec" },
      expect.objectContaining({ existingId: "old-vault" }),
    );
    expect(txInsertValues).not.toHaveBeenCalled();
    expect(txSet).toHaveBeenCalledWith(
      expect.objectContaining({ credentialsVaultId: "old-vault", apiKey: "", webhookSecret: "" }),
    );
  });
});

describe("disconnectGivebutterCredentials", () => {
  it("deletes the row and purges the Vault secret", async () => {
    txSelect.mockResolvedValue([{ credentialsVaultId: "v-1" }]);

    await disconnectGivebutterCredentials("org-1");

    expect(txDeleteWhere).toHaveBeenCalled();
    expect(deleteVaultSecret).toHaveBeenCalledWith("v-1", expect.anything());
  });

  it("deletes the row without a purge when there is no vault secret", async () => {
    txSelect.mockResolvedValue([{ credentialsVaultId: null }]);

    await disconnectGivebutterCredentials("org-1");

    expect(txDeleteWhere).toHaveBeenCalled();
    expect(deleteVaultSecret).not.toHaveBeenCalled();
  });
});
