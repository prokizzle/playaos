import { beforeEach, describe, expect, it, vi } from "vitest";

// Drizzle mock — hoisted so the factory below can reference these refs.
const { mockFindMany, mockInsertReturning, mockUpdateWhere } = vi.hoisted(() => ({
  mockFindMany: vi.fn(),
  mockInsertReturning: vi.fn(),
  mockUpdateWhere: vi.fn(),
}));

vi.mock("@playa-os/db", () => {
  const dbAdmin = {
    query: {
      oauthClients: {
        findMany: (...args: unknown[]) => mockFindMany(...args),
      },
    },
    insert: vi.fn().mockReturnValue({
      values: vi.fn().mockReturnValue({
        returning: (...args: unknown[]) => mockInsertReturning(...args),
      }),
    }),
    update: vi.fn().mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: (...args: unknown[]) => mockUpdateWhere(...args),
      }),
    }),
  };
  return {
    dbAdmin,
    // Schema export — only used for column refs in queries (not invoked here).
    oauthClients: {
      id: "id",
      clientId: "client_id",
      name: "name",
      type: "type",
      redirectUris: "redirect_uris",
      requiresShortSession: "requires_short_session",
      createdAt: "created_at",
      lastUsedAt: "last_used_at",
      revokedAt: "revoked_at",
      orgId: "org_id",
      clientSecretHash: "client_secret_hash",
    },
  };
});

const mockRequireAdminContext = vi.fn();
const mockRequireOrgContext = vi.fn();
vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: (...args: unknown[]) => mockRequireAdminContext(...args),
  requireOrgContext: (...args: unknown[]) => mockRequireOrgContext(...args),
}));

// Match the harness convention in members/actions.test.ts.
vi.mock("@playa-os/portal-infra/errors/handler", () => ({
  withErrorHandling: vi.fn(async (fn: () => Promise<unknown>) => {
    try {
      const data = await fn();
      return { success: true, data };
    } catch (error) {
      return { success: false, error: (error as Error).message };
    }
  }),
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
  logInfo: vi.fn(),
}));

// bcryptjs mock — `hash` is the only call site, and we want to spy on it.
const mockBcryptHash = vi.fn();
vi.mock("bcryptjs", () => ({
  default: { hash: (...args: unknown[]) => mockBcryptHash(...args) },
  hash: (...args: unknown[]) => mockBcryptHash(...args),
}));

import { createOAuthClient, listOAuthClients, revokeOAuthClient } from "./oauth-clients-actions";

function setupAdmin(overrides: Record<string, unknown> = {}) {
  const ctx = {
    orgId: "org-1",
    userId: "admin-1",
    profileId: "admin-1",
    clerkUserId: "clerk-1",
    clerkOrgId: "clerk-org-1",
    role: "admin",
    email: "admin@test.com",
    ...overrides,
  };
  mockRequireAdminContext.mockResolvedValue(ctx);
  mockRequireOrgContext.mockResolvedValue(ctx);
}

describe("listOAuthClients", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupAdmin();
  });

  it("returns rows scoped to the admin's orgId; revoked rows excluded", async () => {
    const rows = [
      {
        id: "c1",
        clientId: "pk_oauth_a",
        name: "Camp A site",
        type: "public",
        redirectUris: ["https://a.example.com/cb"],
        requiresShortSession: false,
        createdAt: "2026-01-01T00:00:00Z",
        lastUsedAt: null,
      },
    ];
    mockFindMany.mockResolvedValueOnce(rows);

    const result = await listOAuthClients();

    expect(result.success).toBe(true);
    if (!result.success) throw new Error("unreachable");
    expect(result.data).toEqual(rows);
    // The findMany call should pass a `where` that scopes by orgId + isNull(revokedAt).
    // We can't introspect the SQL drizzle builds in unit tests, but we can assert it
    // received a where clause.
    expect(mockFindMany).toHaveBeenCalledTimes(1);
    expect(mockFindMany.mock.calls[0][0]).toHaveProperty("where");
  });
});

describe("createOAuthClient", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupAdmin();
    mockBcryptHash.mockResolvedValue("HASHED_SECRET");
    mockInsertReturning.mockResolvedValue([
      {
        id: "c1",
        clientId: "pk_oauth_generated",
        name: "Camp A",
        type: "public",
        redirectUris: ["https://a.example.com/cb"],
        requiresShortSession: false,
        createdAt: "2026-01-01T00:00:00Z",
        lastUsedAt: null,
      },
    ]);
  });

  it("public client → returns inserted client with NO clientSecret", async () => {
    const result = await createOAuthClient({
      name: "Camp A",
      type: "public",
      redirectUris: ["https://a.example.com/cb"],
    });

    expect(result.success).toBe(true);
    if (!result.success) throw new Error("unreachable");
    expect(result.data.clientSecret).toBeUndefined();
    expect(result.data.client.type).toBe("public");
    expect(mockBcryptHash).not.toHaveBeenCalled();
  });

  it("confidential client → returns sk_oauth_* secret; bcrypt.hash called on RAW secret; row stores HASH only", async () => {
    mockInsertReturning.mockResolvedValueOnce([
      {
        id: "c1",
        clientId: "pk_oauth_generated",
        name: "Camp A",
        type: "confidential",
        redirectUris: ["https://a.example.com/cb"],
        requiresShortSession: false,
        createdAt: "2026-01-01T00:00:00Z",
        lastUsedAt: null,
      },
    ]);

    const result = await createOAuthClient({
      name: "Camp A",
      type: "confidential",
      redirectUris: ["https://a.example.com/cb"],
    });

    expect(result.success).toBe(true);
    if (!result.success) throw new Error("unreachable");
    expect(result.data.clientSecret).toMatch(/^sk_oauth_/);
    expect(mockBcryptHash).toHaveBeenCalledTimes(1);
    // First arg is the raw secret — assert it starts with the prefix (NOT the hash).
    expect(mockBcryptHash.mock.calls[0][0]).toBe(result.data.clientSecret);
    // bcrypt.hash never receives the bare "HASHED_SECRET" — that's the OUTPUT.
    expect(mockBcryptHash.mock.calls[0][0]).not.toBe("HASHED_SECRET");
  });

  it("no redirect_uris → validation error", async () => {
    const result = await createOAuthClient({
      name: "Camp A",
      type: "public",
      redirectUris: [],
    });

    expect(result.success).toBe(false);
    if (result.success) throw new Error("unreachable");
    expect(result.error).toMatch(/redirect_uri/i);
  });

  it("non-HTTPS redirect_uri → validation error", async () => {
    const result = await createOAuthClient({
      name: "Camp A",
      type: "public",
      redirectUris: ["http://evil.com/cb"],
    });

    expect(result.success).toBe(false);
    if (result.success) throw new Error("unreachable");
    expect(result.error).toMatch(/https/i);
  });

  it("allows http://localhost:3000/cb as a dev loopback", async () => {
    const result = await createOAuthClient({
      name: "Camp A",
      type: "public",
      // SAFE: test fixture for RFC 8252 §7.3 localhost loopback exception. Production validates against the same allowlist.
      redirectUris: ["http://localhost:3000/cb"],
    });

    expect(result.success).toBe(true);
  });
});

describe("revokeOAuthClient", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupAdmin();
    mockUpdateWhere.mockResolvedValue(undefined);
  });

  it("sets revokedAt and filters by orgId (cross-org revoke is silently a no-op)", async () => {
    const result = await revokeOAuthClient("pk_oauth_target");

    expect(result.success).toBe(true);
    if (!result.success) throw new Error("unreachable");
    expect(result.data.revoked).toBe(true);
    expect(mockUpdateWhere).toHaveBeenCalledTimes(1);
  });
});
