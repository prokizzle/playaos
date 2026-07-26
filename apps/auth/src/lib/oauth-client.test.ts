// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  mockFindFirst: vi.fn(),
}));

vi.mock("@playa-os/db", () => ({
  dbAdmin: {
    query: {
      oauthClients: {
        findFirst: mocks.mockFindFirst,
      },
    },
  },
  oauthClients: { clientId: "clientId", supabaseClientId: "supabaseClientId" },
}));

vi.mock("bcryptjs", () => ({
  default: {
    compare: vi.fn(),
  },
}));

vi.mock("drizzle-orm", () => ({
  eq: (a: unknown, b: unknown) => ({ _eq: [a, b] }),
  or: (...args: unknown[]) => ({ _or: args }),
}));

import bcrypt from "bcryptjs";

import { lookupClient } from "./oauth-client";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("lookupClient", () => {
  it("returns not_found when client row is missing", async () => {
    mocks.mockFindFirst.mockResolvedValue(undefined);
    const result = await lookupClient("missing");
    expect(result).toEqual({ ok: false, reason: "not_found" });
  });

  it("returns revoked when client is revoked", async () => {
    mocks.mockFindFirst.mockResolvedValue({
      clientId: "pk_revoked",
      type: "confidential",
      orgId: "org-1",
      redirectUris: [],
      requiresShortSession: false,
      clientSecretHash: "hash",
      revokedAt: new Date(),
    });
    const result = await lookupClient("pk_revoked", "secret");
    expect(result).toEqual({ ok: false, reason: "revoked" });
  });

  it("returns not_found for an org-less mcp_personal client (served by Supabase, not this path)", async () => {
    mocks.mockFindFirst.mockResolvedValue({
      clientId: "pk_mcp",
      type: "mcp_personal",
      orgId: null,
      redirectUris: ["https://chatgpt.com/connector_platform_oauth_redirect"],
      requiresShortSession: false,
      clientSecretHash: null,
      revokedAt: null,
    });
    const result = await lookupClient("pk_mcp");
    expect(result).toEqual({ ok: false, reason: "not_found" });
  });

  it("returns not_found for an mcp_personal row by type, even if it carries an orgId", async () => {
    mocks.mockFindFirst.mockResolvedValue({
      clientId: "pk_mcp",
      type: "mcp_personal",
      orgId: "org-1",
      redirectUris: ["https://chatgpt.com/connector_platform_oauth_redirect"],
      requiresShortSession: false,
      clientSecretHash: null,
      revokedAt: null,
    });
    const result = await lookupClient("pk_mcp");
    expect(result).toEqual({ ok: false, reason: "not_found" });
  });

  it("rejects unexpected_secret for public clients", async () => {
    mocks.mockFindFirst.mockResolvedValue({
      clientId: "pk_public",
      type: "public",
      orgId: "org-1",
      redirectUris: ["https://camp.example.com/cb"],
      requiresShortSession: false,
      clientSecretHash: null,
      revokedAt: null,
    });
    const result = await lookupClient("pk_public", "should-not-send-secret");
    expect(result).toEqual({ ok: false, reason: "unexpected_secret" });
  });

  it("returns client details for valid public client", async () => {
    mocks.mockFindFirst.mockResolvedValue({
      clientId: "pk_public",
      type: "public",
      orgId: "org-1",
      redirectUris: ["https://camp.example.com/cb"],
      requiresShortSession: true,
      clientSecretHash: null,
      revokedAt: null,
    });
    const result = await lookupClient("pk_public");
    expect(result).toEqual({
      ok: true,
      clientId: "pk_public",
      type: "public",
      orgId: "org-1",
      redirectUris: ["https://camp.example.com/cb"],
      requiresShortSession: true,
    });
    expect(mocks.mockFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          _or: [{ _eq: ["clientId", "pk_public"] }, { _eq: ["supabaseClientId", "pk_public"] }],
        },
      }),
    );
  });

  it("returns the canonical clientId when matched by supabaseClientId", async () => {
    mocks.mockFindFirst.mockResolvedValue({
      clientId: "legacy-client-id",
      type: "public",
      orgId: "org-1",
      redirectUris: ["https://camp.example.com/cb"],
      requiresShortSession: false,
      clientSecretHash: null,
      revokedAt: null,
    });
    const result = await lookupClient("supabase-client-id");
    expect(result).toEqual({
      ok: true,
      clientId: "legacy-client-id",
      type: "public",
      orgId: "org-1",
      redirectUris: ["https://camp.example.com/cb"],
      requiresShortSession: false,
    });
  });

  it("returns bad_secret when confidential hash does not match", async () => {
    mocks.mockFindFirst.mockResolvedValue({
      clientId: "pk_conf",
      type: "confidential",
      orgId: "org-1",
      redirectUris: [],
      requiresShortSession: false,
      clientSecretHash: "hash",
      revokedAt: null,
    });
    vi.mocked(bcrypt.compare).mockResolvedValue(false as never);
    const result = await lookupClient("pk_conf", "wrong");
    expect(result).toEqual({ ok: false, reason: "bad_secret" });
  });

  it("returns client details for valid confidential client", async () => {
    mocks.mockFindFirst.mockResolvedValue({
      clientId: "pk_conf",
      type: "confidential",
      orgId: "org-1",
      redirectUris: [],
      requiresShortSession: false,
      clientSecretHash: "hash",
      revokedAt: null,
    });
    vi.mocked(bcrypt.compare).mockResolvedValue(true as never);
    const result = await lookupClient("pk_conf", "good-secret");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.clientId).toBe("pk_conf");
      expect(result.type).toBe("confidential");
      expect(result.orgId).toBe("org-1");
    }
  });
});
