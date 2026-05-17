// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockTx = {
  insert: vi.fn(),
  update: vi.fn(),
  select: vi.fn(),
  execute: vi.fn(),
};
const mockTransaction = vi.fn(async (cb: (tx: typeof mockTx) => Promise<unknown>) => cb(mockTx));

vi.mock("@playa-os/db", () => ({
  dbAdmin: { transaction: mockTransaction },
  refreshTokens: {
    id: "id",
    tokenHash: "tokenHash",
    orgId: "orgId",
    profileId: "profileId",
    clientId: "clientId",
    parentId: "parentId",
    usedAt: "usedAt",
    invalidatedAt: "invalidatedAt",
    expiresAt: "expiresAt",
  },
  securityEvents: {
    orgId: "orgId",
    profileId: "profileId",
    clientId: "clientId",
    eventType: "eventType",
    metadata: "metadata",
  },
}));

vi.mock("drizzle-orm", () => ({
  and: (...args: unknown[]) => ({ _and: args }),
  eq: (a: unknown, b: unknown) => ({ _eq: [a, b] }),
  isNull: (a: unknown) => ({ _isNull: a }),
  sql: (strings: TemplateStringsArray, ...values: unknown[]) => ({
    queryChunks: strings.join(" "),
    values,
  }),
}));

const { issueRefreshToken, redeemRefreshToken } = await import("./refresh");

interface RefreshRow {
  id: string;
  tokenHash: string;
  orgId: string;
  profileId: string;
  clientId: string;
  parentId: string | null;
  usedAt: string | null;
  invalidatedAt: string | null;
  expiresAt: string;
}

function makeRow(overrides: Partial<RefreshRow> = {}): RefreshRow {
  return {
    id: "row-1",
    tokenHash: "hash-1",
    orgId: "org-1",
    profileId: "p-1",
    clientId: "pk_oauth_test",
    parentId: null,
    usedAt: null,
    invalidatedAt: null,
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    ...overrides,
  };
}

function mockSelectRows(rows: RefreshRow[]): void {
  mockTransaction.mockImplementation(async (cb) => cb(mockTx));
  mockTx.select.mockReturnValue({
    from: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    for: vi.fn().mockResolvedValue(rows),
  });
}

describe("issueRefreshToken", () => {
  beforeEach(() => vi.resetAllMocks());
  afterEach(() => vi.resetAllMocks());

  it("inserts a hashed token row and returns the raw token", async () => {
    const valuesSpy = vi.fn().mockResolvedValue(undefined);
    mockTransaction.mockImplementation(async (cb) => cb(mockTx));
    mockTx.insert.mockReturnValue({ values: valuesSpy });

    const raw = await issueRefreshToken({
      orgId: "org-1",
      profileId: "p-1",
      clientId: "pk_oauth_test",
    });

    // 32 random bytes -> base64url length is ceil(32*8/6) = 43 chars.
    expect(raw.length).toBeGreaterThan(32);
    expect(valuesSpy).toHaveBeenCalledTimes(1);
    const inserted = valuesSpy.mock.calls[0][0];
    // The stored hash must NOT be the raw token.
    expect(inserted.tokenHash).not.toBe(raw);
    expect(typeof inserted.tokenHash).toBe("string");
    expect(inserted.tokenHash.length).toBe(64); // sha256 hex.
    expect(inserted.orgId).toBe("org-1");
    expect(inserted.profileId).toBe("p-1");
    expect(inserted.clientId).toBe("pk_oauth_test");
    expect(inserted.parentId).toBeNull();
  });
});

describe("redeemRefreshToken", () => {
  beforeEach(() => vi.resetAllMocks());
  afterEach(() => vi.resetAllMocks());

  it("happy path: valid + unused + within window + clientId match → ok and marks used", async () => {
    mockSelectRows([makeRow()]);
    const updateSetSpy = vi.fn().mockReturnThis();
    const updateWhereSpy = vi.fn().mockResolvedValue(undefined);
    mockTx.update.mockReturnValue({ set: updateSetSpy, where: updateWhereSpy });
    // chain: .set().where()
    updateSetSpy.mockReturnValue({ where: updateWhereSpy });

    const r = await redeemRefreshToken({ rawToken: "some-raw-token", clientId: "pk_oauth_test" });

    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value).toEqual({ id: "row-1", orgId: "org-1", profileId: "p-1" });
    }
    expect(mockTx.update).toHaveBeenCalled();
    expect(updateSetSpy).toHaveBeenCalledWith(expect.objectContaining({ usedAt: expect.any(String) }));
  });

  it("returns { ok: false, code: 'not_found' } when no row matches the hash", async () => {
    mockSelectRows([]);
    const r = await redeemRefreshToken({ rawToken: "unknown", clientId: "pk_oauth_test" });
    expect(r).toEqual({ ok: false, code: "not_found" });
  });

  it("already-used token → reuse_detected, invalidates chain, writes security event", async () => {
    mockSelectRows([makeRow({ usedAt: new Date(Date.now() - 1000).toISOString() })]);
    mockTx.execute.mockResolvedValue(undefined);
    const insertValuesSpy = vi.fn().mockResolvedValue(undefined);
    mockTx.insert.mockReturnValue({ values: insertValuesSpy });

    const r = await redeemRefreshToken({ rawToken: "stolen", clientId: "pk_oauth_test" });

    expect(r).toEqual({ ok: false, code: "reuse_detected" });
    expect(mockTx.execute).toHaveBeenCalledTimes(1);
    const sqlArg = mockTx.execute.mock.calls[0][0] as { queryChunks: string };
    expect(sqlArg.queryChunks).toContain("WITH RECURSIVE chain");
    expect(insertValuesSpy).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: "refresh_reuse_detected", orgId: "org-1", profileId: "p-1" }),
    );
  });

  it("expired token → expired", async () => {
    mockSelectRows([makeRow({ expiresAt: new Date(Date.now() - 1000).toISOString() })]);
    const r = await redeemRefreshToken({ rawToken: "expired", clientId: "pk_oauth_test" });
    expect(r).toEqual({ ok: false, code: "expired" });
  });

  it("clientId mismatch → client_mismatch", async () => {
    mockSelectRows([makeRow({ clientId: "pk_other" })]);
    const r = await redeemRefreshToken({ rawToken: "any", clientId: "pk_oauth_test" });
    expect(r).toEqual({ ok: false, code: "client_mismatch" });
  });
});
