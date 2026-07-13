import { afterEach, describe, expect, it, vi } from "vitest";

const clientMethods = vi.hoisted(() => ({
  getWebhook: vi.fn(),
  listWebhooks: vi.fn(),
  createWebhook: vi.fn(),
  updateWebhook: vi.fn(),
}));

vi.mock("./client", () => {
  class GivebutterApiError extends Error {
    statusCode: number;
    responseBody?: unknown;
    constructor(message: string, statusCode: number, responseBody?: unknown) {
      super(message);
      this.name = "GivebutterApiError";
      this.statusCode = statusCode;
      this.responseBody = responseBody;
    }
  }
  return {
    GivebutterApiError,
    GivebutterClient: vi.fn(function GivebutterClient() {
      return clientMethods;
    }),
  };
});

import { GivebutterApiError } from "./client";
import { GIVEBUTTER_WEBHOOK_EVENTS, provisionGivebutterWebhook } from "./webhooks";

const URL = "https://brc.playaos.app/api/webhooks/givebutter";

describe("provisionGivebutterWebhook", () => {
  afterEach(() => {
    vi.resetAllMocks();
  });

  it("creates a new webhook when none exists and no id is stored", async () => {
    clientMethods.listWebhooks.mockResolvedValue({ data: [] });
    clientMethods.createWebhook.mockResolvedValue({ id: "wh-new", url: URL, signature: "whsec_new" });

    await expect(provisionGivebutterWebhook({ apiKey: "gb-key", webhookUrl: URL })).resolves.toEqual({
      webhookId: "wh-new",
      signingSecret: "whsec_new",
    });

    expect(clientMethods.createWebhook).toHaveBeenCalledWith({ url: URL, events: GIVEBUTTER_WEBHOOK_EVENTS });
    expect(clientMethods.updateWebhook).not.toHaveBeenCalled();
    expect(clientMethods.getWebhook).not.toHaveBeenCalled();
  });

  it("reuses and updates the stored webhook id without creating", async () => {
    clientMethods.getWebhook.mockResolvedValue({ id: "wh-stored", url: URL, signature: "whsec_old" });
    clientMethods.listWebhooks.mockResolvedValue({ data: [{ id: "wh-stored", url: URL, signature: "whsec_old" }] });
    clientMethods.updateWebhook.mockResolvedValue({ id: "wh-stored", url: URL, signature: "whsec_old" });

    await expect(
      provisionGivebutterWebhook({ apiKey: "gb-key", webhookUrl: URL, existingWebhookId: "wh-stored" }),
    ).resolves.toEqual({ webhookId: "wh-stored", signingSecret: "whsec_old" });

    expect(clientMethods.getWebhook).toHaveBeenCalledWith("wh-stored");
    expect(clientMethods.updateWebhook).toHaveBeenCalledWith("wh-stored", {
      url: URL,
      events: GIVEBUTTER_WEBHOOK_EVENTS,
    });
    expect(clientMethods.listWebhooks).toHaveBeenCalled();
    expect(clientMethods.createWebhook).not.toHaveBeenCalled();
  });

  it("disables orphaned url matches when the stored webhook id resolves", async () => {
    clientMethods.getWebhook.mockResolvedValue({ id: "wh-stored", url: URL, signature: "whsec_old" });
    clientMethods.listWebhooks.mockResolvedValue({
      data: [
        { id: "wh-orphan", url: URL, signature: null },
        { id: "wh-stored", url: URL, signature: "whsec_old" },
      ],
    });
    clientMethods.updateWebhook.mockResolvedValue({ id: "wh-stored", url: URL, signature: "whsec_old" });

    await expect(
      provisionGivebutterWebhook({ apiKey: "gb-key", webhookUrl: URL, existingWebhookId: "wh-stored" }),
    ).resolves.toEqual({ webhookId: "wh-stored", signingSecret: "whsec_old" });

    expect(clientMethods.updateWebhook).toHaveBeenNthCalledWith(1, "wh-orphan", {
      url: URL,
      events: GIVEBUTTER_WEBHOOK_EVENTS,
      enabled: false,
    });
    expect(clientMethods.updateWebhook).toHaveBeenNthCalledWith(2, "wh-stored", {
      url: URL,
      events: GIVEBUTTER_WEBHOOK_EVENTS,
    });
  });

  it("reuses the stored secret when an existing webhook read omits it", async () => {
    clientMethods.getWebhook.mockResolvedValue({ id: "wh-stored", url: URL, signature: null });
    clientMethods.listWebhooks.mockResolvedValue({ data: [{ id: "wh-stored", url: URL, signature: null }] });
    clientMethods.updateWebhook.mockResolvedValue({ id: "wh-stored", url: URL, signature: null });

    await expect(
      provisionGivebutterWebhook({
        apiKey: "gb-key",
        webhookUrl: URL,
        existingWebhookId: "wh-stored",
        existingWebhookSecret: "whsec_local",
      }),
    ).resolves.toEqual({ webhookId: "wh-stored", signingSecret: "whsec_local" });

    expect(clientMethods.updateWebhook).toHaveBeenCalledWith("wh-stored", {
      url: URL,
      events: GIVEBUTTER_WEBHOOK_EVENTS,
    });
    expect(clientMethods.listWebhooks).toHaveBeenCalled();
    expect(clientMethods.createWebhook).not.toHaveBeenCalled();
  });

  it("falls back to url-matching when the stored id 404s, then updates the match (no duplicate)", async () => {
    clientMethods.getWebhook.mockRejectedValue(new GivebutterApiError("not found", 404));
    clientMethods.listWebhooks.mockResolvedValue({ data: [{ id: "wh-found", url: URL, signature: "whsec_found" }] });
    clientMethods.updateWebhook.mockResolvedValue({ id: "wh-found", url: URL, signature: "whsec_found" });

    await expect(
      provisionGivebutterWebhook({ apiKey: "gb-key", webhookUrl: URL, existingWebhookId: "wh-gone" }),
    ).resolves.toEqual({ webhookId: "wh-found", signingSecret: "whsec_found" });

    expect(clientMethods.updateWebhook).toHaveBeenCalledWith("wh-found", {
      url: URL,
      events: GIVEBUTTER_WEBHOOK_EVENTS,
    });
    expect(clientMethods.createWebhook).not.toHaveBeenCalled();
  });

  it("matches an existing webhook by url on first connect instead of creating a duplicate", async () => {
    clientMethods.listWebhooks.mockResolvedValue({ data: [{ id: "wh-existing", url: URL, signature: "whsec_x" }] });
    clientMethods.updateWebhook.mockResolvedValue({ id: "wh-existing", url: URL, signature: "whsec_x" });

    await expect(provisionGivebutterWebhook({ apiKey: "gb-key", webhookUrl: URL })).resolves.toEqual({
      webhookId: "wh-existing",
      signingSecret: "whsec_x",
    });

    expect(clientMethods.updateWebhook).toHaveBeenCalledWith("wh-existing", {
      url: URL,
      events: GIVEBUTTER_WEBHOOK_EVENTS,
    });
    expect(clientMethods.createWebhook).not.toHaveBeenCalled();
  });

  it("re-reads the webhook to obtain the signing secret when create omits it", async () => {
    clientMethods.listWebhooks.mockResolvedValue({ data: [] });
    clientMethods.createWebhook.mockResolvedValue({ id: "wh-new", url: URL, signature: null });
    clientMethods.getWebhook.mockResolvedValue({ id: "wh-new", url: URL, signature: "whsec_refetched" });

    await expect(provisionGivebutterWebhook({ apiKey: "gb-key", webhookUrl: URL })).resolves.toEqual({
      webhookId: "wh-new",
      signingSecret: "whsec_refetched",
    });

    expect(clientMethods.getWebhook).toHaveBeenCalledWith("wh-new");
  });

  it("replaces an orphaned webhook when Givebutter does not expose its secret", async () => {
    clientMethods.listWebhooks.mockResolvedValue({
      data: [
        { id: "wh-orphan", url: URL, signature: null },
        { id: "wh-orphan-2", url: URL, signature: null },
      ],
    });
    clientMethods.updateWebhook.mockResolvedValue({ id: "wh-orphan", url: URL, signature: null });
    clientMethods.createWebhook.mockResolvedValue({ id: "wh-new", url: URL, signature: "whsec_new" });

    await expect(provisionGivebutterWebhook({ apiKey: "gb-key", webhookUrl: URL })).resolves.toEqual({
      webhookId: "wh-new",
      signingSecret: "whsec_new",
    });

    expect(clientMethods.updateWebhook).toHaveBeenNthCalledWith(1, "wh-orphan", {
      url: URL,
      events: GIVEBUTTER_WEBHOOK_EVENTS,
      enabled: false,
    });
    expect(clientMethods.updateWebhook).toHaveBeenNthCalledWith(2, "wh-orphan-2", {
      url: URL,
      events: GIVEBUTTER_WEBHOOK_EVENTS,
      enabled: false,
    });
    expect(clientMethods.createWebhook).toHaveBeenCalledWith({ url: URL, events: GIVEBUTTER_WEBHOOK_EVENTS });
  });

  it("prefers a matching webhook with a signature over an orphan", async () => {
    clientMethods.listWebhooks.mockResolvedValue({
      data: [
        { id: "wh-orphan", url: URL, signature: null },
        { id: "wh-known", url: URL, signature: "whsec_known" },
      ],
    });
    clientMethods.updateWebhook.mockResolvedValue({ id: "wh-known", url: URL, signature: null });

    await expect(provisionGivebutterWebhook({ apiKey: "gb-key", webhookUrl: URL })).resolves.toEqual({
      webhookId: "wh-known",
      signingSecret: "whsec_known",
    });

    expect(clientMethods.updateWebhook).toHaveBeenNthCalledWith(1, "wh-orphan", {
      url: URL,
      events: GIVEBUTTER_WEBHOOK_EVENTS,
      enabled: false,
    });
    expect(clientMethods.updateWebhook).toHaveBeenNthCalledWith(2, "wh-known", {
      url: URL,
      events: GIVEBUTTER_WEBHOOK_EVENTS,
    });
    expect(clientMethods.createWebhook).not.toHaveBeenCalled();
  });

  it("recovers an existing webhook when creation reports a duplicate", async () => {
    clientMethods.listWebhooks.mockReset();
    clientMethods.listWebhooks
      .mockResolvedValueOnce({ data: [] })
      .mockResolvedValueOnce({ data: [{ id: "wh-existing", url: URL, signature: "whsec_existing" }] });
    clientMethods.createWebhook.mockRejectedValue(
      new GivebutterApiError("duplicate", 422, { message: "A webhook with these values already exists." }),
    );
    clientMethods.updateWebhook.mockResolvedValue({ id: "wh-existing", url: URL, signature: "whsec_existing" });

    await expect(provisionGivebutterWebhook({ apiKey: "gb-key", webhookUrl: URL })).resolves.toEqual({
      webhookId: "wh-existing",
      signingSecret: "whsec_existing",
    });

    expect(clientMethods.updateWebhook).toHaveBeenCalledWith("wh-existing", {
      url: URL,
      events: GIVEBUTTER_WEBHOOK_EVENTS,
    });
  });

  it("disables a secretless duplicate before creating a replacement", async () => {
    clientMethods.listWebhooks
      .mockResolvedValueOnce({ data: [] })
      .mockResolvedValueOnce({ data: [{ id: "wh-orphan", url: URL, signature: null }] });
    clientMethods.createWebhook
      .mockRejectedValueOnce(
        new GivebutterApiError("duplicate", 422, { message: "A webhook with these values already exists." }),
      )
      .mockResolvedValueOnce({ id: "wh-new", url: URL, signature: "whsec_new" });

    await expect(provisionGivebutterWebhook({ apiKey: "gb-key", webhookUrl: URL })).resolves.toEqual({
      webhookId: "wh-new",
      signingSecret: "whsec_new",
    });

    expect(clientMethods.updateWebhook).toHaveBeenCalledWith("wh-orphan", {
      url: URL,
      events: GIVEBUTTER_WEBHOOK_EVENTS,
      enabled: false,
    });
    expect(clientMethods.createWebhook).toHaveBeenCalledTimes(2);
  });

  it("throws when no signing secret can be obtained", async () => {
    clientMethods.listWebhooks.mockResolvedValue({ data: [] });
    clientMethods.createWebhook.mockResolvedValue({ id: "wh-new", url: URL, signature: null });
    clientMethods.getWebhook.mockResolvedValue({ id: "wh-new", url: URL, signature: null });

    await expect(provisionGivebutterWebhook({ apiKey: "gb-key", webhookUrl: URL })).rejects.toThrow(
      /did not return a signing secret/,
    );
  });

  it("uses caller-supplied events when provided", async () => {
    clientMethods.listWebhooks.mockResolvedValue({ data: [] });
    clientMethods.createWebhook.mockResolvedValue({ id: "wh-new", url: URL, signature: "whsec_new" });

    await provisionGivebutterWebhook({ apiKey: "gb-key", webhookUrl: URL, events: ["plan.created"] });

    expect(clientMethods.createWebhook).toHaveBeenCalledWith({ url: URL, events: ["plan.created"] });
  });
});
