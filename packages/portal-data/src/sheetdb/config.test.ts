import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  findFirstArgs: [] as unknown[],
  getVaultSecret: vi.fn(),
  upsertVaultSecret: vi.fn(),
  deleteVaultSecret: vi.fn(),
  txSelectRows: [] as unknown[],
  txSelectWhere: [] as unknown[],
  txUpdateSet: vi.fn(),
  txUpdateWhere: [] as unknown[],
  txInsertValues: vi.fn(),
  txDeleteWhere: [] as unknown[],
}));

vi.mock("@playa-os/db", () => ({
  getVaultSecret: mocks.getVaultSecret,
  upsertVaultSecret: mocks.upsertVaultSecret,
  deleteVaultSecret: mocks.deleteVaultSecret,
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      orgIntegrations: {
        findFirst: (args: unknown) => {
          mocks.findFirstArgs.push(args);
          return mocks.findFirst(args);
        },
      },
    },
    transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        select: () => ({
          from: () => ({
            where: (w: unknown) => {
              mocks.txSelectWhere.push(w);
              return { limit: () => Promise.resolve(mocks.txSelectRows) };
            },
          }),
        }),
        update: () => ({
          set: (v: unknown) => {
            mocks.txUpdateSet(v);
            return {
              where: (w: unknown) => {
                mocks.txUpdateWhere.push(w);
                return Promise.resolve(undefined);
              },
            };
          },
        }),
        insert: () => ({
          values: (v: unknown) => {
            mocks.txInsertValues(v);
            return Promise.resolve(undefined);
          },
        }),
        delete: () => ({
          where: (w: unknown) => {
            mocks.txDeleteWhere.push(w);
            return Promise.resolve(undefined);
          },
        }),
      }),
  },
}));

import {
  disconnectSheetdbConfig,
  getSheetdbConfig,
  requireSheetdbConfig,
  SHEETDB_CATEGORY,
  SHEETDB_PROVIDER,
  saveSheetdbConfig,
} from "./config";
import { SheetdbError, SheetdbNotEnabledError } from "./errors";

const dialect = new PgDialect();
const render = (where: unknown) => dialect.sqlToQuery(where as SQL);

const lastWhere = () => render((mocks.findFirstArgs.at(-1) as { where: unknown }).where);

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findFirstArgs.length = 0;
  mocks.txSelectRows = [];
  mocks.txSelectWhere.length = 0;
  mocks.txUpdateWhere.length = 0;
  mocks.txDeleteWhere.length = 0;
  mocks.upsertVaultSecret.mockResolvedValue("vault-1");
});

describe("getSheetdbConfig", () => {
  it("returns null when the camp has no row", async () => {
    mocks.findFirst.mockResolvedValue(undefined);
    await expect(getSheetdbConfig("org-1")).resolves.toBeNull();
    expect(mocks.getVaultSecret).not.toHaveBeenCalled();
  });

  it("filters on orgId, provider, category google_sheets, scope org and isActive", async () => {
    mocks.findFirst.mockResolvedValue(undefined);
    await getSheetdbConfig("org-b");
    const q = lastWhere();
    expect(q.sql).toContain('"org_integrations"."org_id" = $1');
    expect(q.sql).toContain('"org_integrations"."provider" = $2');
    expect(q.sql).toContain('"org_integrations"."category" = $3');
    expect(q.sql).toContain('"org_integrations"."scope" = $4');
    expect(q.sql).toContain('"org_integrations"."is_active" = $5');
    expect(q.params).toEqual(["org-b", SHEETDB_PROVIDER, SHEETDB_CATEGORY, "org", true]);
    expect(SHEETDB_CATEGORY).toBe("google_sheets");
  });

  it("reads the api id from Vault and trims it", async () => {
    mocks.findFirst.mockResolvedValue({ credentialsVaultId: "vault-1" });
    mocks.getVaultSecret.mockResolvedValue({ apiId: "  abc123  " });
    await expect(getSheetdbConfig("org-1")).resolves.toEqual({ apiId: "abc123" });
    expect(mocks.getVaultSecret).toHaveBeenCalledWith("vault-1");
  });

  it("throws when the active row has no Vault pointer", async () => {
    mocks.findFirst.mockResolvedValue({ credentialsVaultId: null });
    const err = await getSheetdbConfig("org-1").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SheetdbError);
    expect(err).not.toBeInstanceOf(SheetdbNotEnabledError);
  });

  it("throws when the Vault secret is missing", async () => {
    mocks.findFirst.mockResolvedValue({ credentialsVaultId: "vault-1" });
    mocks.getVaultSecret.mockResolvedValue(null);
    await expect(getSheetdbConfig("org-1")).rejects.toBeInstanceOf(SheetdbError);
  });

  it.each([
    ["a blank id", { apiId: "   " }],
    ["a non-string id", { apiId: 42 }],
    ["an empty object", {}],
  ])("throws on an invalid secret (%s) without echoing values", async (_label, secret) => {
    mocks.findFirst.mockResolvedValue({ credentialsVaultId: "vault-1" });
    mocks.getVaultSecret.mockResolvedValue(secret);
    const err = await getSheetdbConfig("org-1").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SheetdbError);
    expect(err).not.toBeInstanceOf(SheetdbNotEnabledError);
    expect((err as Error).message).toMatch(/SheetDB integration config is invalid/);
  });
});

describe("requireSheetdbConfig", () => {
  it("throws SheetdbNotEnabledError (not a vendor SheetdbError) when there is no active config", async () => {
    mocks.findFirst.mockResolvedValue(undefined);
    const err = await requireSheetdbConfig("org-1").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SheetdbNotEnabledError);
    expect(err).not.toBeInstanceOf(SheetdbError);
  });

  it("returns the config when enabled", async () => {
    mocks.findFirst.mockResolvedValue({ credentialsVaultId: "vault-1" });
    mocks.getVaultSecret.mockResolvedValue({ apiId: "abc123" });
    await expect(requireSheetdbConfig("org-1")).resolves.toEqual({ apiId: "abc123" });
  });
});

describe("saveSheetdbConfig", () => {
  it("writes the api id to Vault and inserts an active org-scoped google_sheets row", async () => {
    mocks.txSelectRows = [];
    await saveSheetdbConfig("org-1", { apiId: " abc123 " });

    expect(mocks.upsertVaultSecret).toHaveBeenCalledWith(
      { apiId: "abc123" },
      { existingId: undefined, db: expect.anything() },
    );
    expect(mocks.txInsertValues).toHaveBeenCalledWith({
      orgId: "org-1",
      scope: "org",
      provider: SHEETDB_PROVIDER,
      category: SHEETDB_CATEGORY,
      metadata: {},
      credentials: {},
      credentialsVaultId: "vault-1",
      isActive: true,
    });
    expect(mocks.txUpdateSet).not.toHaveBeenCalled();
  });

  it("updates the existing row in place, reusing its Vault secret id", async () => {
    mocks.txSelectRows = [{ id: "row-1", credentialsVaultId: "vault-old" }];
    await saveSheetdbConfig("org-1", { apiId: "abc123" });

    expect(mocks.upsertVaultSecret).toHaveBeenCalledWith(
      { apiId: "abc123" },
      { existingId: "vault-old", db: expect.anything() },
    );
    expect(mocks.txInsertValues).not.toHaveBeenCalled();
    expect(mocks.txUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        scope: "org",
        category: SHEETDB_CATEGORY,
        metadata: {},
        credentials: {},
        credentialsVaultId: "vault-1",
        isActive: true,
      }),
    );
    expect(render(mocks.txUpdateWhere[0]).params).toEqual(["row-1"]);
    expect(mocks.deleteVaultSecret).not.toHaveBeenCalled();
  });

  it("rejects an invalid config before touching the database", async () => {
    await expect(saveSheetdbConfig("org-1", { apiId: "  " })).rejects.toThrow();
    expect(mocks.txSelectWhere).toHaveLength(0);
    expect(mocks.upsertVaultSecret).not.toHaveBeenCalled();
  });
});

describe("disconnectSheetdbConfig", () => {
  it("deletes the row and purges the Vault secret in one transaction", async () => {
    mocks.txSelectRows = [{ credentialsVaultId: "vault-1" }];
    await disconnectSheetdbConfig("org-1");

    expect(render(mocks.txDeleteWhere[0]).params).toEqual(["org-1", SHEETDB_PROVIDER]);
    expect(mocks.deleteVaultSecret).toHaveBeenCalledWith("vault-1", { db: expect.anything() });
  });

  it("deletes the row without a Vault purge when there is no pointer", async () => {
    mocks.txSelectRows = [{ credentialsVaultId: null }];
    await disconnectSheetdbConfig("org-1");
    expect(mocks.deleteVaultSecret).not.toHaveBeenCalled();
  });
});
