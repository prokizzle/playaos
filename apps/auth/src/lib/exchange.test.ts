// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockTx = {
  insert: vi.fn(),
  update: vi.fn(),
  select: vi.fn(),
};
const mockTransaction = vi.fn(async (cb: (tx: typeof mockTx) => Promise<unknown>) => cb(mockTx));

vi.mock("@playa-os/db", () => ({
  dbAdmin: { transaction: mockTransaction },
  exchangeCodes: {
    code: "code",
    orgId: "orgId",
    profileId: "profileId",
    clientId: "clientId",
    codeChallenge: "codeChallenge",
    returnTo: "returnTo",
    expiresAt: "expiresAt",
    redeemedAt: "redeemedAt",
  },
}));

vi.mock("drizzle-orm", () => ({
  and: (...args: unknown[]) => ({ _and: args }),
  eq: (a: unknown, b: unknown) => ({ _eq: [a, b] }),
}));

const { issueExchangeCode, redeemExchangeCode } = await import("./exchange");

// Sample S256 challenge for the RFC 7636 example verifier
// `dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk`.
const RFC_CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
const RFC_VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";

interface CodeRow {
  code: string;
  orgId: string;
  profileId: string;
  clientId: string;
  codeChallenge: string;
  returnTo: string;
  expiresAt: string;
  redeemedAt: string | null;
}

function makeRow(overrides: Partial<CodeRow> = {}): CodeRow {
  return {
    code: "abc123",
    orgId: "org-1",
    profileId: "p-1",
    clientId: "pk_oauth_test",
    codeChallenge: RFC_CHALLENGE,
    returnTo: "https://camp.example.com/cb",
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    redeemedAt: null,
    ...overrides,
  };
}

// Wires up `mockTx.select(...).from(...).where(...).for("update")` to resolve
// with the supplied rows. Called from every redeem test.
function mockSelectRows(rows: CodeRow[]): void {
  mockTransaction.mockImplementation(async (cb) => cb(mockTx));
  mockTx.select.mockReturnValue({
    from: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    for: vi.fn().mockResolvedValue(rows),
  });
}

describe("issueExchangeCode", () => {
  beforeEach(() => vi.resetAllMocks());
  afterEach(() => vi.resetAllMocks());

  it("inserts a code and returns it", async () => {
    mockTransaction.mockImplementation(async (cb) => cb(mockTx));
    mockTx.insert.mockReturnValue({
      values: vi.fn().mockReturnThis(),
      returning: vi.fn().mockResolvedValue([{ code: "abc123" }]),
    });
    const code = await issueExchangeCode({
      orgId: "org-1",
      profileId: "p-1",
      clientId: "pk_oauth_test",
      codeChallenge: "challenge",
      returnTo: "https://camp.example.com/cb",
    });
    expect(code).toBe("abc123");
  });
});

describe("redeemExchangeCode", () => {
  beforeEach(() => vi.resetAllMocks());

  it("succeeds when row is valid + not redeemed + within window + PKCE matches", async () => {
    mockSelectRows([makeRow()]);
    mockTx.update.mockReturnValue({
      set: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue(undefined),
    });

    const r = await redeemExchangeCode({
      code: "abc123",
      codeVerifier: RFC_VERIFIER,
      clientId: "pk_oauth_test",
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.orgId).toBe("org-1");
      expect(r.value.profileId).toBe("p-1");
    }
  });

  it("rejects when the code row is missing", async () => {
    mockSelectRows([]);
    const r = await redeemExchangeCode({
      code: "abc123",
      codeVerifier: "v",
      clientId: "pk_oauth_test",
    });
    expect(r).toEqual({ ok: false, code: "code_not_found" });
  });

  it("rejects a row that's already been redeemed", async () => {
    mockSelectRows([makeRow({ redeemedAt: new Date(Date.now() - 1000).toISOString() })]);
    const r = await redeemExchangeCode({
      code: "abc123",
      codeVerifier: "v",
      clientId: "pk_oauth_test",
    });
    expect(r).toEqual({ ok: false, code: "code_already_redeemed" });
  });

  it("rejects expired code", async () => {
    mockSelectRows([makeRow({ expiresAt: new Date(Date.now() - 1000).toISOString() })]);
    const r = await redeemExchangeCode({ code: "abc123", codeVerifier: "v", clientId: "pk_oauth_test" });
    expect(r).toEqual({ ok: false, code: "code_expired" });
  });

  it("rejects wrong PKCE verifier", async () => {
    mockSelectRows([makeRow()]);
    const r = await redeemExchangeCode({ code: "abc123", codeVerifier: "wrong", clientId: "pk_oauth_test" });
    expect(r).toEqual({ ok: false, code: "pkce_mismatch" });
  });

  it("rejects client_id mismatch", async () => {
    mockSelectRows([makeRow({ clientId: "pk_real" })]);
    const r = await redeemExchangeCode({
      code: "abc123",
      codeVerifier: "v",
      clientId: "pk_other",
    });
    expect(r).toEqual({ ok: false, code: "client_mismatch" });
  });
});
