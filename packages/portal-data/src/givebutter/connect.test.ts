import { afterEach, describe, expect, it, vi } from "vitest";

const orgFindFirst = vi.hoisted(() => vi.fn());
const gbFindFirst = vi.hoisted(() => vi.fn());
const insertValues = vi.hoisted(() => vi.fn());
const onConflictDoUpdate = vi.hoisted(() => vi.fn());
const provisionMock = vi.hoisted(() => vi.fn());

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      organizations: { findFirst: (...a: unknown[]) => orgFindFirst(...a) },
      givebutterIntegrations: { findFirst: (...a: unknown[]) => gbFindFirst(...a) },
    },
    insert: () => ({
      values: (...a: unknown[]) => {
        insertValues(...a);
        return { onConflictDoUpdate: (...c: unknown[]) => onConflictDoUpdate(...c) };
      },
    }),
  },
}));
vi.mock("@playa-os/db/schema", () => ({ givebutterIntegrations: { orgId: "gb.orgId" }, organizations: {} }));
vi.mock("@playa-os/shared", () => ({ BASE_DOMAIN: "playaos.app" }));
vi.mock("drizzle-orm", () => ({ eq: vi.fn() }));
vi.mock("./webhooks", () => ({ provisionGivebutterWebhook: (...a: unknown[]) => provisionMock(...a) }));

import { connectGivebutterIntegration, givebutterWebhookUrl } from "./connect";

describe("givebutterWebhookUrl", () => {
  it("builds the per-org subdomain receiver url", () => {
    expect(givebutterWebhookUrl("brc")).toBe("https://brc.playaos.app/api/webhooks/givebutter");
  });
});

describe("connectGivebutterIntegration", () => {
  afterEach(() => vi.clearAllMocks());

  it("provisions with the org url + stored webhook id, then upserts the returned secret", async () => {
    orgFindFirst.mockResolvedValue({ slug: "brc" });
    gbFindFirst.mockResolvedValue({ webhookId: "wh-old", webhookSecret: "whsec_old" });
    provisionMock.mockResolvedValue({ webhookId: "wh-new", signingSecret: "whsec_new" });
    onConflictDoUpdate.mockResolvedValue(undefined);

    await connectGivebutterIntegration({ orgId: "org-1", apiKey: "gb-key", widgetAccountId: "acct-1" });

    expect(provisionMock).toHaveBeenCalledWith({
      apiKey: "gb-key",
      webhookUrl: "https://brc.playaos.app/api/webhooks/givebutter",
      existingWebhookId: "wh-old",
      existingWebhookSecret: "whsec_old",
    });
    expect(insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: "org-1",
        apiKey: "gb-key",
        widgetAccountId: "acct-1",
        webhookSecret: "whsec_new",
        webhookId: "wh-new",
        isActive: true,
      }),
    );
    expect(onConflictDoUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        set: expect.objectContaining({
          apiKey: "gb-key",
          widgetAccountId: "acct-1",
          webhookSecret: "whsec_new",
          webhookId: "wh-new",
          isActive: true,
        }),
      }),
    );
  });

  it("passes null existingWebhookId when no integration row exists yet", async () => {
    orgFindFirst.mockResolvedValue({ slug: "brc" });
    gbFindFirst.mockResolvedValue(undefined);
    provisionMock.mockResolvedValue({ webhookId: "wh-new", signingSecret: "whsec_new" });
    onConflictDoUpdate.mockResolvedValue(undefined);

    await connectGivebutterIntegration({ orgId: "org-1", apiKey: "gb-key", widgetAccountId: "acct-1" });

    expect(provisionMock).toHaveBeenCalledWith(expect.objectContaining({ existingWebhookId: null }));
  });

  it("throws and writes nothing when the org has no subdomain", async () => {
    orgFindFirst.mockResolvedValue({ slug: null });

    await expect(
      connectGivebutterIntegration({ orgId: "org-1", apiKey: "gb-key", widgetAccountId: "acct-1" }),
    ).rejects.toThrow(/no subdomain/);
    expect(provisionMock).not.toHaveBeenCalled();
    expect(insertValues).not.toHaveBeenCalled();
  });
});
