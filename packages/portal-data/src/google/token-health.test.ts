import { beforeEach, describe, expect, it, vi } from "vitest";

const selectWhere = vi.hoisted(() => vi.fn());
const dbMock = vi.hoisted(() => {
  const selectFrom = vi.fn(() => ({
    innerJoin: vi.fn(() => ({
      innerJoin: vi.fn(() => ({
        where: vi.fn(() => ({ orderBy: selectWhere })),
      })),
    })),
  }));
  return {
    select: vi.fn(() => ({ from: selectFrom })),
  };
});

const sendEmail = vi.hoisted(() => vi.fn());
const refreshAccessToken = vi.hoisted(() => vi.fn());
const resolveGoogleTokens = vi.hoisted(() => vi.fn());
const saveAdminGoogleTokens = vi.hoisted(() => vi.fn());
const logWarning = vi.hoisted(() => vi.fn());
const logError = vi.hoisted(() => vi.fn());

vi.mock("@playa-os/db/client", () => ({ dbAdmin: dbMock }));
vi.mock("@playa-os/db/schema", () => ({
  adminGoogleTokens: {
    userId: "agt.userId",
    orgId: "agt.orgId",
    tokenExpiresAt: "agt.tokenExpiresAt",
    credentialsVaultId: "agt.credentialsVaultId",
    accessToken: "agt.accessToken",
    refreshToken: "agt.refreshToken",
    grantedScopes: "agt.grantedScopes",
  },
  profiles: { id: "p.id", orgId: "p.orgId", email: "p.email", firstName: "p.firstName" },
  organizations: { id: "o.id", slug: "o.slug" },
}));
vi.mock("drizzle-orm", () => ({
  and: vi.fn((...args: unknown[]) => ({ type: "and", args })),
  asc: vi.fn((a: unknown) => ({ type: "asc", a })),
  eq: vi.fn((a: unknown, b: unknown) => ({ type: "eq", a, b })),
  gte: vi.fn((a: unknown, b: unknown) => ({ type: "gte", a, b })),
  isNotNull: vi.fn((a: unknown) => ({ type: "isNotNull", a })),
  lte: vi.fn((a: unknown, b: unknown) => ({ type: "lte", a, b })),
  sql: Object.assign((strings: TemplateStringsArray, ...values: unknown[]) => ({ strings, values }), {
    raw: vi.fn(),
  }),
}));
vi.mock("@playa-os/shared", () => ({
  orgOrigin: (slug: string) => `https://${slug}.playaos.app`,
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError, logWarning }));
vi.mock("../email/client", () => ({ sendEmail }));
vi.mock("../email/templates/broadcast", () => ({ BroadcastEmail: () => null }));
vi.mock("./config", () => ({ refreshAccessToken }));
vi.mock("./credentials", () => ({ resolveGoogleTokens, saveAdminGoogleTokens }));
vi.mock("./errors", () => {
  class GoogleAuthError extends Error {
    code: string;
    constructor(message: string, code: string) {
      super(message);
      this.code = code;
    }
  }
  return { GoogleAuthError };
});

const { runGoogleTokenHealth } = await import("./token-health");

beforeEach(() => {
  vi.clearAllMocks();
  selectWhere.mockReset();
  selectWhere.mockResolvedValue([]);
  sendEmail.mockResolvedValue({ success: true });
  saveAdminGoogleTokens.mockResolvedValue(true);
  process.env.GOOGLE_CLIENT_ID = "client";
  process.env.GOOGLE_CLIENT_SECRET = "secret";
});

describe("runGoogleTokenHealth", () => {
  it("returns empty stats when no tokens are in the window", async () => {
    const stats = await runGoogleTokenHealth({ now: new Date("2026-09-16T12:00:00Z") });
    expect(stats).toMatchObject({ scanned: 0, refreshed: 0, emailsAttempted: 0, failed: 0 });
    expect(refreshAccessToken).not.toHaveBeenCalled();
  });

  it("refreshes tokens inside the 48h window and skips email", async () => {
    selectWhere.mockResolvedValueOnce([
      {
        userId: "u1",
        orgId: "org-1",
        tokenExpiresAt: "2026-09-17T00:00:00.000Z",
        credentialsVaultId: null,
        accessToken: "a",
        refreshToken: "r",
        grantedScopes: ["calendar"],
        email: "admin@camp.example",
        firstName: "Ada",
        orgSlug: "waffles",
      },
    ]);
    resolveGoogleTokens.mockResolvedValueOnce({
      access_token: "a",
      refresh_token: "r",
      token_expires_at: "2026-09-17T00:00:00.000Z",
      granted_scopes: ["calendar"],
    });
    refreshAccessToken.mockResolvedValueOnce({ access_token: "a2", expires_in: 3600 });

    const stats = await runGoogleTokenHealth({ now: new Date("2026-09-16T12:00:00Z") });
    expect(stats).toMatchObject({ scanned: 1, refreshed: 1, emailsAttempted: 0 });
    expect(saveAdminGoogleTokens).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "u1",
        expectedTokenExpiresAt: "2026-09-17T00:00:00.000Z",
        expectedGrantedScopes: ["calendar"],
      }),
    );
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("emails the token owner when proactive refresh fails", async () => {
    selectWhere.mockResolvedValueOnce([
      {
        userId: "u1",
        orgId: "org-1",
        tokenExpiresAt: "2026-09-17T00:00:00.000Z",
        credentialsVaultId: null,
        accessToken: "a",
        refreshToken: "r",
        grantedScopes: [],
        email: "admin@camp.example",
        firstName: "Ada",
        orgSlug: "waffles",
      },
    ]);
    resolveGoogleTokens.mockResolvedValueOnce({
      access_token: "a",
      refresh_token: "r",
      token_expires_at: "2026-09-17T00:00:00.000Z",
      granted_scopes: [],
    });
    const { GoogleAuthError } = await import("./errors");
    refreshAccessToken.mockRejectedValueOnce(new GoogleAuthError("revoked", "INVALID_GRANT"));

    const stats = await runGoogleTokenHealth({ now: new Date("2026-09-16T12:00:00Z") });
    expect(stats).toMatchObject({ scanned: 1, refreshed: 0, emailsAttempted: 1, failed: 1 });
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "admin@camp.example",
        orgId: "org-1",
        emailType: "broadcast",
      }),
    );
  });

  it("counts a row once when both the refresh and its warning email fail", async () => {
    selectWhere.mockResolvedValueOnce([
      {
        userId: "u1",
        orgId: "org-1",
        tokenExpiresAt: "2026-09-17T00:00:00.000Z",
        credentialsVaultId: null,
        accessToken: "a",
        refreshToken: "r",
        grantedScopes: [],
        email: "admin@camp.example",
        firstName: "Ada",
        orgSlug: "waffles",
      },
    ]);
    resolveGoogleTokens.mockResolvedValueOnce({
      access_token: "a",
      refresh_token: "r",
      token_expires_at: "2026-09-17T00:00:00.000Z",
      granted_scopes: [],
    });
    const { GoogleAuthError } = await import("./errors");
    refreshAccessToken.mockRejectedValueOnce(new GoogleAuthError("revoked", "INVALID_GRANT"));
    sendEmail.mockRejectedValueOnce(new Error("smtp down"));

    const stats = await runGoogleTokenHealth({ now: new Date("2026-09-16T12:00:00Z") });

    expect(stats).toMatchObject({ scanned: 1, emailsAttempted: 1, failed: 1 });
  });

  it("emails only (no refresh) for tokens outside 48h but inside 7 days", async () => {
    selectWhere.mockResolvedValueOnce([
      {
        userId: "u1",
        orgId: "org-1",
        tokenExpiresAt: "2026-09-21T00:00:00.000Z",
        credentialsVaultId: null,
        accessToken: "a",
        refreshToken: "r",
        grantedScopes: [],
        email: "admin@camp.example",
        firstName: null,
        orgSlug: "waffles",
      },
    ]);

    const stats = await runGoogleTokenHealth({ now: new Date("2026-09-16T12:00:00Z") });
    expect(stats).toMatchObject({ scanned: 1, refreshed: 0, emailsAttempted: 1 });
    expect(refreshAccessToken).not.toHaveBeenCalled();
    expect(sendEmail).toHaveBeenCalledOnce();
  });

  it("stops starting work past deadlineAt", async () => {
    selectWhere.mockResolvedValueOnce([
      {
        userId: "u1",
        orgId: "org-1",
        tokenExpiresAt: "2026-09-21T00:00:00.000Z",
        credentialsVaultId: null,
        accessToken: "a",
        refreshToken: "r",
        grantedScopes: [],
        email: "a@x.com",
        firstName: null,
        orgSlug: "waffles",
      },
    ]);

    const stats = await runGoogleTokenHealth({
      now: new Date("2026-09-16T12:00:00Z"),
      deadlineAt: Date.now() - 1,
    });
    expect(stats).toMatchObject({ scanned: 0, deadlineHit: true, truncated: true });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("stops the loop when a warning email loses its race with the deadline", async () => {
    // Row 1's send never settles, so the deadline race rejects it; row 2 must not be
    // attempted at all, and the run must report the interruption rather than a clean sweep.
    selectWhere.mockResolvedValueOnce([
      {
        userId: "u1",
        orgId: "org-1",
        tokenExpiresAt: "2026-09-21T00:00:00.000Z",
        credentialsVaultId: null,
        accessToken: "a",
        refreshToken: "r",
        grantedScopes: [],
        email: "a@x.com",
        firstName: null,
        orgSlug: "waffles",
      },
      {
        userId: "u2",
        orgId: "org-2",
        tokenExpiresAt: "2026-09-21T00:00:00.000Z",
        credentialsVaultId: null,
        accessToken: "b",
        refreshToken: "r",
        grantedScopes: [],
        email: "b@x.com",
        firstName: null,
        orgSlug: "waffles",
      },
    ]);
    sendEmail.mockImplementationOnce(() => new Promise<never>(() => undefined));

    const stats = await runGoogleTokenHealth({
      now: new Date("2026-09-16T12:00:00Z"),
      deadlineAt: Date.now() + 100,
    });

    expect(stats).toMatchObject({
      scanned: 2,
      emailsAttempted: 1,
      failed: 1,
      deadlineHit: true,
      truncated: true,
    });
    expect(sendEmail).toHaveBeenCalledOnce();
  });

  it("still emails expiry warnings when Google OAuth env is missing", async () => {
    delete process.env.GOOGLE_CLIENT_ID;
    delete process.env.GOOGLE_CLIENT_SECRET;
    selectWhere.mockResolvedValueOnce([
      {
        userId: "u1",
        orgId: "org-1",
        tokenExpiresAt: "2026-09-17T00:00:00.000Z",
        credentialsVaultId: null,
        accessToken: "a",
        refreshToken: "r",
        grantedScopes: [],
        email: "admin@camp.example",
        firstName: "Ada",
        orgSlug: "waffles",
      },
    ]);

    const stats = await runGoogleTokenHealth({ now: new Date("2026-09-16T12:00:00Z") });
    expect(stats).toMatchObject({ scanned: 1, refreshed: 0, skippedNoCreds: 1, emailsAttempted: 1 });
    expect(refreshAccessToken).not.toHaveBeenCalled();
    expect(sendEmail).toHaveBeenCalledOnce();
  });

  it("counts an unusable (blank) refresh token as a failed refresh so the run reports partial", async () => {
    selectWhere.mockResolvedValueOnce([
      {
        userId: "u1",
        orgId: "org-1",
        tokenExpiresAt: "2026-09-17T00:00:00.000Z",
        credentialsVaultId: null,
        accessToken: "a",
        refreshToken: "r",
        grantedScopes: [],
        email: "admin@camp.example",
        firstName: "Ada",
        orgSlug: "waffles",
      },
    ]);
    // Vault resolves the row but hands back no usable refresh token.
    resolveGoogleTokens.mockResolvedValueOnce({
      access_token: "a",
      refresh_token: "   ",
      token_expires_at: "2026-09-17T00:00:00.000Z",
      granted_scopes: [],
    });

    const stats = await runGoogleTokenHealth({ now: new Date("2026-09-16T12:00:00Z") });
    expect(stats).toMatchObject({ scanned: 1, refreshed: 0, emailsAttempted: 1, failed: 1 });
    expect(refreshAccessToken).not.toHaveBeenCalled();
    expect(sendEmail).toHaveBeenCalledOnce();
  });
});
