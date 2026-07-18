import { beforeEach, describe, expect, it, vi } from "vitest";

const { requirePlatformUser, requireOrgAccess, gbFindFirst, orgFindFirst, connectGivebutter } = vi.hoisted(() => ({
  requirePlatformUser: vi.fn(),
  requireOrgAccess: vi.fn(),
  gbFindFirst: vi.fn(),
  orgFindFirst: vi.fn(),
  connectGivebutter: vi.fn(),
}));

vi.mock("@/lib/platform-auth", () => ({ requirePlatformUser, requireOrgAccess }));
vi.mock("@/lib/cache/invalidate", () => ({ invalidate: { givebutterIntegrations: vi.fn() } }));
vi.mock("@playa-os/portal-data/givebutter/connect", () => ({
  connectGivebutterIntegration: (...a: unknown[]) => connectGivebutter(...a),
}));

vi.mock("@playa-os/db", () => ({
  dbAdmin: {
    query: {
      givebutterIntegrations: { findFirst: (...a: unknown[]) => gbFindFirst(...a) },
      organizations: { findFirst: (...a: unknown[]) => orgFindFirst(...a) },
    },
  },
  givebutterIntegrations: {},
  organizations: {},
}));

vi.mock("drizzle-orm", () => ({ eq: vi.fn() }));

vi.mock("@playa-os/portal-data/givebutter/credentials", () => ({
  resolveGivebutterSecrets: async (row: { apiKey?: string; webhookSecret?: string }) => ({
    apiKey: row.apiKey ?? "",
    webhookSecret: row.webhookSecret ?? "",
  }),
  disconnectGivebutterCredentials: vi.fn(),
}));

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
    gbFindFirst.mockResolvedValue({
      apiKey: "sk_live_secret1234",
      widgetAccountId: "acct-1",
      webhookSecret: "whatever",
      isActive: true,
    });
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
  it("provisions on valid input (trims the api key)", async () => {
    connectGivebutter.mockResolvedValue(undefined);
    const result = await saveGivebutterAction(ORG, { apiKey: "  key-1 ", widgetAccountId: " acct-1 " });
    expect(result).toEqual({ success: true });
    expect(connectGivebutter).toHaveBeenCalledWith({ orgId: ORG, apiKey: "key-1", widgetAccountId: "acct-1" });
  });

  it("rejects an empty api key and does not provision", async () => {
    const result = await saveGivebutterAction(ORG, { apiKey: "", widgetAccountId: "acct-1" });
    expect(result).toEqual({ success: false, error: "API key is required." });
    expect(connectGivebutter).not.toHaveBeenCalled();
  });

  it("rejects an empty widget account ID and does not provision", async () => {
    const result = await saveGivebutterAction(ORG, { apiKey: "key-1", widgetAccountId: " " });
    expect(result).toEqual({ success: false, error: "Givebutter Widget Account ID is required." });
    expect(connectGivebutter).not.toHaveBeenCalled();
  });

  it("returns a friendly error when provisioning fails", async () => {
    connectGivebutter.mockRejectedValue(new Error("Givebutter 401"));
    const result = await saveGivebutterAction(ORG, { apiKey: "key-1", widgetAccountId: "acct-1" });
    expect(result).toEqual({
      success: false,
      error: "Could not connect to Givebutter. Verify the API key and try again.",
    });
  });

  it("surfaces the actionable no-subdomain error instead of the generic message", async () => {
    connectGivebutter.mockRejectedValue(
      new Error("This org has no subdomain yet, so a Givebutter webhook cannot be provisioned."),
    );
    const result = await saveGivebutterAction(ORG, { apiKey: "key-1", widgetAccountId: "acct-1" });
    expect(result).toEqual({
      success: false,
      error: "This org has no subdomain yet, so a Givebutter webhook cannot be provisioned.",
    });
  });
});
