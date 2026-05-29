import { beforeEach, describe, expect, it, vi } from "vitest";

const { requirePlatformUser, requireOrgAccess, gbFindFirst, orgFindFirst, insertOnConflict } = vi.hoisted(() => ({
  requirePlatformUser: vi.fn(),
  requireOrgAccess: vi.fn(),
  gbFindFirst: vi.fn(),
  orgFindFirst: vi.fn(),
  insertOnConflict: vi.fn(),
}));

vi.mock("@/lib/platform-auth", () => ({ requirePlatformUser, requireOrgAccess }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("@playa-os/db", () => ({
  db: {
    query: {
      givebutterIntegrations: { findFirst: (...a: unknown[]) => gbFindFirst(...a) },
      organizations: { findFirst: (...a: unknown[]) => orgFindFirst(...a) },
    },
    insert: vi.fn(() => ({
      values: vi.fn(() => ({ onConflictDoUpdate: (...a: unknown[]) => insertOnConflict(...a) })),
    })),
  },
  givebutterIntegrations: {},
  organizations: {},
}));

vi.mock("drizzle-orm", () => ({ eq: vi.fn() }));

import { getGivebutterStatusAction, saveGivebutterAction } from "./givebutter-actions";

const ORG = "00000000-0000-4000-8000-000000000001";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "playaos.app");
  requirePlatformUser.mockResolvedValue({ id: "caller-supa" });
  requireOrgAccess.mockResolvedValue({ id: ORG, name: "BRC", slug: "brc" });
  orgFindFirst.mockResolvedValue({ slug: "brc" });
});

describe("getGivebutterStatusAction", () => {
  it("masks credentials — never returns raw apiKey/webhookSecret", async () => {
    gbFindFirst.mockResolvedValue({ apiKey: "sk_live_secret1234", webhookSecret: "whatever", isActive: true });
    const result = await getGivebutterStatusAction(ORG);
    expect(result).toMatchObject({ connected: true, isActive: true, apiKeyLast4: "1234", webhookSecretSet: true });
    expect(JSON.stringify(result)).not.toContain("sk_live_secret1234");
  });

  it("returns not_authorized when requireOrgAccess returns null", async () => {
    requireOrgAccess.mockResolvedValue(null);
    await expect(getGivebutterStatusAction(ORG)).resolves.toMatchObject({ error: "not_authorized" });
  });
});

describe("saveGivebutterAction", () => {
  it("upserts on valid input (trims values)", async () => {
    insertOnConflict.mockResolvedValue(undefined);
    const result = await saveGivebutterAction(ORG, { apiKey: "  key-1 ", webhookSecret: " secret-1 " });
    expect(result).toEqual({ success: true });
    expect(insertOnConflict).toHaveBeenCalledTimes(1);
  });

  it("rejects empty credentials and does not write", async () => {
    const result = await saveGivebutterAction(ORG, { apiKey: "", webhookSecret: "secret" });
    expect(result).toEqual({ success: false, error: "API key and webhook secret are both required." });
    expect(insertOnConflict).not.toHaveBeenCalled();
  });
});
