import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGbFindFirst, mockOrgFindFirst, mockInsertOnConflict, mockUpdateWhere, mockDeleteWhere, mockInvalidate } =
  vi.hoisted(() => ({
    mockGbFindFirst: vi.fn(),
    mockOrgFindFirst: vi.fn(),
    mockInsertOnConflict: vi.fn(),
    mockUpdateWhere: vi.fn(),
    mockDeleteWhere: vi.fn(),
    mockInvalidate: vi.fn(),
  }));

vi.mock("@playa-os/db", () => {
  const dbAdmin = {
    query: {
      givebutterIntegrations: { findFirst: (...args: unknown[]) => mockGbFindFirst(...args) },
      organizations: { findFirst: (...args: unknown[]) => mockOrgFindFirst(...args) },
    },
    insert: vi.fn().mockReturnValue({
      values: vi.fn().mockReturnValue({ onConflictDoUpdate: (...args: unknown[]) => mockInsertOnConflict(...args) }),
    }),
    update: vi.fn().mockReturnValue({
      set: vi.fn().mockReturnValue({ where: (...args: unknown[]) => mockUpdateWhere(...args) }),
    }),
    delete: vi.fn().mockReturnValue({ where: (...args: unknown[]) => mockDeleteWhere(...args) }),
  };
  return {
    dbAdmin,
    givebutterIntegrations: {
      id: "id",
      orgId: "org_id",
      apiKey: "api_key",
      webhookSecret: "webhook_secret",
      isActive: "is_active",
    },
    organizations: { id: "id", slug: "slug" },
  };
});

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: vi.fn().mockResolvedValue({ orgId: "org-1", userId: "user-1", role: "admin" }),
}));

vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: { settingsIntegrations: () => mockInvalidate() } }));

import {
  disconnectGivebutter,
  getGivebutterIntegration,
  saveGivebutterIntegration,
  setGivebutterActive,
} from "./givebutter-actions";

beforeEach(() => {
  vi.clearAllMocks();
  mockOrgFindFirst.mockResolvedValue({ slug: "brc" });
  mockInsertOnConflict.mockResolvedValue(undefined);
  mockUpdateWhere.mockResolvedValue(undefined);
  mockDeleteWhere.mockResolvedValue(undefined);
});

describe("getGivebutterIntegration", () => {
  it("returns not-connected with a webhook URL when no row exists", async () => {
    mockGbFindFirst.mockResolvedValue(undefined);
    const result = await getGivebutterIntegration();
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.connected).toBe(false);
    expect(result.data.webhookUrl).toContain("brc.");
    expect(result.data.webhookUrl).toContain("/api/webhooks/givebutter");
  });

  it("masks credentials when connected — never returns raw apiKey/webhookSecret", async () => {
    mockGbFindFirst.mockResolvedValue({ apiKey: "sk_live_secret1234", webhookSecret: "whatever", isActive: true });
    const result = await getGivebutterIntegration();
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data).toEqual({
      connected: true,
      isActive: true,
      apiKeyLast4: "1234",
      webhookSecretSet: true,
      webhookUrl: expect.stringContaining("/api/webhooks/givebutter"),
    });
    expect(JSON.stringify(result.data)).not.toContain("sk_live_secret1234");
    expect(JSON.stringify(result.data)).not.toContain("whatever");
  });

  it("returns empty webhook URL when the org has no slug", async () => {
    mockGbFindFirst.mockResolvedValue(undefined);
    mockOrgFindFirst.mockResolvedValue(undefined);
    const result = await getGivebutterIntegration();
    expect(result.success && result.data.webhookUrl).toBe("");
  });
});

describe("saveGivebutterIntegration", () => {
  it("upserts and invalidates on valid input", async () => {
    const result = await saveGivebutterIntegration({ apiKey: "  key-1 ", webhookSecret: " secret-1 " });
    expect(result.success).toBe(true);
    expect(mockInsertOnConflict).toHaveBeenCalledTimes(1);
    expect(mockInvalidate).toHaveBeenCalledTimes(1);
  });

  it("rejects empty credentials and does not write", async () => {
    const result = await saveGivebutterIntegration({ apiKey: "", webhookSecret: "secret" });
    expect(result.success).toBe(false);
    expect(mockInsertOnConflict).not.toHaveBeenCalled();
    expect(mockInvalidate).not.toHaveBeenCalled();
  });

  it("rejects whitespace-only secret", async () => {
    const result = await saveGivebutterIntegration({ apiKey: "key", webhookSecret: "   " });
    expect(result.success).toBe(false);
    expect(mockInsertOnConflict).not.toHaveBeenCalled();
  });
});

describe("setGivebutterActive / disconnectGivebutter", () => {
  it("setGivebutterActive updates and invalidates", async () => {
    const result = await setGivebutterActive(false);
    expect(result.success).toBe(true);
    expect(mockUpdateWhere).toHaveBeenCalledTimes(1);
    expect(mockInvalidate).toHaveBeenCalledTimes(1);
  });

  it("disconnectGivebutter deletes and invalidates", async () => {
    const result = await disconnectGivebutter();
    expect(result.success).toBe(true);
    expect(mockDeleteWhere).toHaveBeenCalledTimes(1);
    expect(mockInvalidate).toHaveBeenCalledTimes(1);
  });
});
