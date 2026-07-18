import { afterEach, describe, expect, it, vi } from "vitest";

const orgFindFirst = vi.hoisted(() => vi.fn());
const gbFindFirst = vi.hoisted(() => vi.fn());
const saveCreds = vi.hoisted(() => vi.fn());
const resolveSecrets = vi.hoisted(() => vi.fn());
const provisionMock = vi.hoisted(() => vi.fn());

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      organizations: { findFirst: (...a: unknown[]) => orgFindFirst(...a) },
      givebutterIntegrations: { findFirst: (...a: unknown[]) => gbFindFirst(...a) },
    },
  },
}));
vi.mock("@playa-os/db/schema", () => ({ givebutterIntegrations: { orgId: "gb.orgId" }, organizations: {} }));
vi.mock("@playa-os/shared", () => ({ BASE_DOMAIN: "playaos.app" }));
vi.mock("drizzle-orm", () => ({ eq: vi.fn() }));
vi.mock("./credentials", () => ({
  saveGivebutterCredentials: (...a: unknown[]) => saveCreds(...a),
  resolveGivebutterSecrets: (...a: unknown[]) => resolveSecrets(...a),
}));
vi.mock("./webhooks", () => ({ provisionGivebutterWebhook: (...a: unknown[]) => provisionMock(...a) }));

import { connectGivebutterIntegration, givebutterWebhookUrl } from "./connect";

describe("givebutterWebhookUrl", () => {
  it("builds the per-org subdomain receiver url", () => {
    expect(givebutterWebhookUrl("brc")).toBe("https://brc.playaos.app/api/webhooks/givebutter");
  });
});

describe("connectGivebutterIntegration", () => {
  afterEach(() => vi.clearAllMocks());

  it("provisions with the org url + stored webhook id, then saves the returned secret to Vault", async () => {
    orgFindFirst.mockResolvedValue({ slug: "brc" });
    gbFindFirst.mockResolvedValue({ credentialsVaultId: "v-1", apiKey: "", webhookId: "wh-old", webhookSecret: "" });
    resolveSecrets.mockResolvedValue({ apiKey: "gb-key-old", webhookSecret: "whsec_old" });
    provisionMock.mockResolvedValue({ webhookId: "wh-new", signingSecret: "whsec_new" });
    saveCreds.mockResolvedValue(undefined);

    await connectGivebutterIntegration({ orgId: "org-1", apiKey: "gb-key", widgetAccountId: "acct-1" });

    // The existing webhook secret is resolved from Vault and passed back to provisioning.
    expect(provisionMock).toHaveBeenCalledWith({
      apiKey: "gb-key",
      webhookUrl: "https://brc.playaos.app/api/webhooks/givebutter",
      existingWebhookId: "wh-old",
      existingWebhookSecret: "whsec_old",
    });
    // Secrets are persisted through the Vault helper, not a plaintext column write.
    expect(saveCreds).toHaveBeenCalledWith({
      orgId: "org-1",
      apiKey: "gb-key",
      webhookSecret: "whsec_new",
      widgetAccountId: "acct-1",
      webhookId: "wh-new",
    });
  });

  it("passes null existingWebhookId and skips secret resolution when no integration row exists yet", async () => {
    orgFindFirst.mockResolvedValue({ slug: "brc" });
    gbFindFirst.mockResolvedValue(undefined);
    provisionMock.mockResolvedValue({ webhookId: "wh-new", signingSecret: "whsec_new" });
    saveCreds.mockResolvedValue(undefined);

    await connectGivebutterIntegration({ orgId: "org-1", apiKey: "gb-key", widgetAccountId: "acct-1" });

    expect(provisionMock).toHaveBeenCalledWith(expect.objectContaining({ existingWebhookId: null }));
    expect(resolveSecrets).not.toHaveBeenCalled();
    expect(saveCreds).toHaveBeenCalledWith(expect.objectContaining({ orgId: "org-1", webhookSecret: "whsec_new" }));
  });

  it("throws and writes nothing when the org has no subdomain", async () => {
    orgFindFirst.mockResolvedValue({ slug: null });

    await expect(
      connectGivebutterIntegration({ orgId: "org-1", apiKey: "gb-key", widgetAccountId: "acct-1" }),
    ).rejects.toThrow(/no subdomain/);
    expect(provisionMock).not.toHaveBeenCalled();
    expect(saveCreds).not.toHaveBeenCalled();
  });
});
