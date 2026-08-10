import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockExecute, mockTxSelect, mockTxExecute, mockTxSet, mockTxUpdateWhere, mockTxInsertValues } = vi.hoisted(
  () => ({
    mockExecute: vi.fn(),
    mockTxSelect: vi.fn(),
    mockTxExecute: vi.fn(),
    mockTxSet: vi.fn(),
    mockTxUpdateWhere: vi.fn().mockResolvedValue(undefined),
    mockTxInsertValues: vi.fn().mockResolvedValue(undefined),
  }),
);

vi.mock("./client", () => ({
  dbAdmin: {
    execute: (...args: unknown[]) => mockExecute(...args),
    transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        execute: (...args: unknown[]) => mockTxExecute(...args),
        select: () => ({ from: () => ({ where: () => ({ limit: () => mockTxSelect() }) }) }),
        update: () => ({
          set: (...args: unknown[]) => {
            mockTxSet(...args);
            return { where: (...w: unknown[]) => mockTxUpdateWhere(...w) };
          },
        }),
        insert: () => ({ values: (...args: unknown[]) => mockTxInsertValues(...args) }),
      };
      return fn(tx);
    },
  },
}));

import {
  deleteVaultSecret,
  getOrgSecret,
  getVaultSecret,
  saveIntegrationCredentialsToVault,
  upsertVaultSecret,
} from "./vault";

describe("upsertVaultSecret", () => {
  beforeEach(() => mockExecute.mockReset());

  it("creates a new secret and returns its id when no existingId", async () => {
    mockExecute.mockResolvedValueOnce([{ id: "vault-uuid-1" }]);
    const id = await upsertVaultSecret({ apiKey: "re_x" });
    expect(id).toBe("vault-uuid-1");
    expect(mockExecute).toHaveBeenCalledOnce();
  });

  it("updates in place and returns the existing id", async () => {
    mockExecute.mockResolvedValueOnce([]);
    const id = await upsertVaultSecret({ apiKey: "re_y" }, { existingId: "vault-uuid-2" });
    expect(id).toBe("vault-uuid-2");
    expect(mockExecute).toHaveBeenCalledOnce();
  });

  it("throws when create returns no id", async () => {
    mockExecute.mockResolvedValueOnce([]);
    await expect(upsertVaultSecret({ apiKey: "re_z" })).rejects.toThrow("no id");
  });

  it("uses the provided executor (tx) instead of dbAdmin", async () => {
    const txExecute = vi.fn().mockResolvedValueOnce([{ id: "vault-uuid-3" }]);
    const id = await upsertVaultSecret({ apiKey: "re_t" }, { db: { execute: txExecute } as never });
    expect(id).toBe("vault-uuid-3");
    expect(txExecute).toHaveBeenCalledOnce();
    expect(mockExecute).not.toHaveBeenCalled();
  });
});

describe("getVaultSecret", () => {
  beforeEach(() => mockExecute.mockReset());

  it("parses the decrypted secret JSON", async () => {
    mockExecute.mockResolvedValueOnce([{ decrypted_secret: JSON.stringify({ apiKey: "re_x", port: 587 }) }]);
    await expect(getVaultSecret("id-1")).resolves.toEqual({ apiKey: "re_x", port: 587 });
  });

  it("returns null when the secret is missing", async () => {
    mockExecute.mockResolvedValueOnce([]);
    await expect(getVaultSecret("id-missing")).resolves.toBeNull();
  });
});

describe("getOrgSecret (PLA-332)", () => {
  const orgId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

  beforeEach(() => mockExecute.mockReset());

  it("returns the plaintext from public.get_org_secret", async () => {
    mockExecute.mockResolvedValueOnce([{ secret: JSON.stringify({ apiKey: "re_x" }) }]);
    await expect(getOrgSecret(orgId, "resend")).resolves.toBe(JSON.stringify({ apiKey: "re_x" }));
    expect(mockExecute).toHaveBeenCalledOnce();
  });

  it("returns null when the RPC yields no row / null secret", async () => {
    mockExecute.mockResolvedValueOnce([{ secret: null }]);
    await expect(getOrgSecret(orgId, "missing")).resolves.toBeNull();
  });
});

describe("deleteVaultSecret", () => {
  beforeEach(() => mockExecute.mockReset());

  it("deletes the secret by id", async () => {
    mockExecute.mockResolvedValueOnce([]);
    await deleteVaultSecret("id-1");
    expect(mockExecute).toHaveBeenCalledOnce();
  });
});

describe("saveIntegrationCredentialsToVault", () => {
  beforeEach(() => {
    mockTxSelect.mockReset();
    mockTxExecute.mockReset();
    mockTxSet.mockReset();
    mockTxUpdateWhere.mockReset();
    mockTxInsertValues.mockReset();
  });

  it("creates a secret and inserts a new row when none exists", async () => {
    mockTxSelect.mockResolvedValueOnce([]); // no existing row
    mockTxExecute.mockResolvedValueOnce([{ id: "new-vault" }]); // vault.create_secret

    await saveIntegrationCredentialsToVault({
      orgId: "org-1",
      scope: "org",
      provider: "resend",
      credentials: { apiKey: "re_x" },
    });

    expect(mockTxInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: "org-1", provider: "resend", credentialsVaultId: "new-vault" }),
    );
    expect(mockTxSet).not.toHaveBeenCalled();
  });

  it("reuses the existing secret id and clears legacy credentials on update", async () => {
    mockTxSelect.mockResolvedValueOnce([{ id: "row-1", credentialsVaultId: "old-vault" }]);
    mockTxExecute.mockResolvedValueOnce([]); // vault.update_secret

    await saveIntegrationCredentialsToVault({
      orgId: null,
      scope: "platform",
      provider: "smtp",
      credentials: { host: "h" },
    });

    expect(mockTxInsertValues).not.toHaveBeenCalled();
    expect(mockTxSet).toHaveBeenCalledWith(
      expect.objectContaining({ credentialsVaultId: "old-vault", credentials: {} }),
    );
    expect(mockTxUpdateWhere).toHaveBeenCalled();
  });
});
