import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  findFirstArgs: [] as unknown[],
  txSelectRows: [] as unknown[],
  txSelectWhere: [] as unknown[],
  txUpdateSet: vi.fn(),
  txUpdateWhere: [] as unknown[],
  txInsertValues: vi.fn(),
  deleteVaultSecret: vi.fn(),
}));

vi.mock("@playa-os/db", () => ({ deleteVaultSecret: mocks.deleteVaultSecret }));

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
      }),
  },
}));

import {
  DUSTJUNKIE_CATEGORY,
  DUSTJUNKIE_PROVIDER,
  getDustjunkieConfig,
  requireDustjunkieConfig,
  saveDustjunkieConfig,
} from "./config";
import { DustjunkieError, DustjunkieNotEnabledError } from "./errors";

const dialect = new PgDialect();
const render = (where: unknown) => dialect.sqlToQuery(where as SQL);

const VALID = {
  appId: "app1",
  campId: "camp1",
  campName: "Waffles and House",
  sourcePage: "wafflecamp-member-portal",
};

const lastWhere = () => render((mocks.findFirstArgs.at(-1) as { where: unknown }).where);

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findFirstArgs.length = 0;
  mocks.txSelectRows = [];
  mocks.txSelectWhere.length = 0;
  mocks.txUpdateWhere.length = 0;
});

describe("getDustjunkieConfig", () => {
  it("returns null when the camp has no row", async () => {
    mocks.findFirst.mockResolvedValue(undefined);
    await expect(getDustjunkieConfig("org-1")).resolves.toBeNull();
  });

  it("returns null for an inactive row: the query only matches is_active = true", async () => {
    mocks.findFirst.mockResolvedValue(undefined);
    await expect(getDustjunkieConfig("org-1")).resolves.toBeNull();
    const q = lastWhere();
    expect(q.sql).toContain('"org_integrations"."is_active" = $5');
    expect(q.params[4]).toBe(true);
  });

  // #1955 review: category/scope are not DB-enforced, so a row left on the default
  // "transactional" category (which also shadows the email provider) must not enable the integration.
  it("filters on orgId, provider, category bike_rentals, scope org and isActive — and only the given orgId", async () => {
    mocks.findFirst.mockResolvedValue(undefined);
    await getDustjunkieConfig("org-b");
    const q = lastWhere();
    expect(q.sql).toContain('"org_integrations"."org_id" = $1');
    expect(q.sql).toContain('"org_integrations"."provider" = $2');
    expect(q.sql).toContain('"org_integrations"."category" = $3');
    expect(q.sql).toContain('"org_integrations"."scope" = $4');
    expect(q.sql).toContain('"org_integrations"."is_active" = $5');
    expect(q.params).toEqual(["org-b", DUSTJUNKIE_PROVIDER, DUSTJUNKIE_CATEGORY, "org", true]);
  });

  it("returns the trimmed config for a valid active row", async () => {
    mocks.findFirst.mockResolvedValue({ metadata: { ...VALID, campName: "  Waffles and House  " } });
    await expect(getDustjunkieConfig("org-1")).resolves.toEqual(VALID);
  });

  it.each([
    ["a blank field", { ...VALID, campId: "   " }],
    ["a missing field", { appId: "app1", campName: "Waffles and House", sourcePage: "p" }],
    ["a non-string field", { ...VALID, appId: 42 }],
    ["an empty object", {}],
  ])("throws on invalid metadata (%s) without echoing values", async (_label, metadata) => {
    mocks.findFirst.mockResolvedValue({ metadata });
    const err = await getDustjunkieConfig("org-1").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(DustjunkieNotEnabledError);
    expect(err).not.toBeInstanceOf(DustjunkieError);
    expect((err as Error).message).toMatch(/DustJunkie integration config is invalid/);
    expect((err as Error).message).not.toContain("Waffles");
  });
});

describe("requireDustjunkieConfig", () => {
  it("throws DustjunkieNotEnabledError (not a vendor DustjunkieError) when there is no active config", async () => {
    mocks.findFirst.mockResolvedValue(undefined);
    const err = await requireDustjunkieConfig("org-1").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DustjunkieNotEnabledError);
    expect(err).not.toBeInstanceOf(DustjunkieError);
  });

  it("returns the config when enabled", async () => {
    mocks.findFirst.mockResolvedValue({ metadata: VALID });
    await expect(requireDustjunkieConfig("org-1")).resolves.toEqual(VALID);
  });
});

describe("saveDustjunkieConfig", () => {
  it("inserts an active org-scoped bike_rentals row with no credentials when none exists", async () => {
    mocks.txSelectRows = [];
    await saveDustjunkieConfig("org-1", { ...VALID, appId: " app1 " });

    expect(mocks.txInsertValues).toHaveBeenCalledWith({
      orgId: "org-1",
      scope: "org",
      provider: DUSTJUNKIE_PROVIDER,
      category: DUSTJUNKIE_CATEGORY,
      metadata: VALID,
      credentials: {},
      isActive: true,
    });
    expect(DUSTJUNKIE_CATEGORY).toBe("bike_rentals");
    expect(mocks.txUpdateSet).not.toHaveBeenCalled();

    const select = render(mocks.txSelectWhere[0]);
    expect(select.sql).toContain('"org_integrations"."org_id" = $1');
    expect(select.sql).toContain('"org_integrations"."provider" = $2');
    expect(select.params).toEqual(["org-1", DUSTJUNKIE_PROVIDER]);
  });

  it("updates the existing row in place, forcing category bike_rentals, scope org and no Vault pointer", async () => {
    mocks.txSelectRows = [{ id: "row-1", credentialsVaultId: null }];
    await saveDustjunkieConfig("org-1", VALID);

    expect(mocks.txInsertValues).not.toHaveBeenCalled();
    expect(mocks.txUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        scope: "org",
        category: "bike_rentals",
        metadata: VALID,
        credentials: {},
        credentialsVaultId: null,
        isActive: true,
      }),
    );
    expect(render(mocks.txUpdateWhere[0]).params).toEqual(["row-1"]);
    expect(mocks.deleteVaultSecret).not.toHaveBeenCalled();
  });

  // #1955 review: an existing row carrying a Vault pointer must not stay active with a stale secret.
  it("clears a stale Vault pointer and deletes its secret inside the same transaction", async () => {
    mocks.txSelectRows = [{ id: "row-1", credentialsVaultId: "vault-secret-1" }];
    await saveDustjunkieConfig("org-1", VALID);

    expect(mocks.txUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ credentialsVaultId: null }));
    expect(mocks.deleteVaultSecret).toHaveBeenCalledWith("vault-secret-1", { db: expect.anything() });
    expect(mocks.deleteVaultSecret.mock.invocationCallOrder[0]).toBeGreaterThan(
      mocks.txUpdateSet.mock.invocationCallOrder[0] ?? Number.POSITIVE_INFINITY,
    );
  });

  it("rejects an invalid config before touching the database", async () => {
    await expect(saveDustjunkieConfig("org-1", { ...VALID, sourcePage: "" })).rejects.toThrow();
    expect(mocks.txSelectWhere).toHaveLength(0);
    expect(mocks.txInsertValues).not.toHaveBeenCalled();
  });
});
