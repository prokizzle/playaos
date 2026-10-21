import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ load: vi.fn(), receive: vi.fn(), commit: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("./config", () => ({ loadReceivingContext: mocks.load }));
vi.mock("./adapters", () => ({ getReceivingAdapter: () => ({ receive: mocks.receive }) }));
vi.mock("../../applications/receive-reply", () => ({ receiveConfiguredApplicationReply: mocks.commit }));

import { handleReceivingRequest } from "./handler";
import { ReceivingError } from "./types";

const context = {
  orgId: "org-1",
  hostname: "camp.playaos.app",
  credentials: { apiKey: "secret" },
  config: { inboundDomain: "updates.example.com", forwardingIntegrationId: "sender-1" },
};
const request = (body = "{}"): Request =>
  new Request("https://camp.playaos.app/api/webhooks/email/ses", { method: "POST", body });
beforeEach(() => {
  vi.resetAllMocks();
  mocks.load.mockResolvedValue(context);
  mocks.receive.mockResolvedValue({ provider: "ses", messageId: "message-1" });
  mocks.commit.mockResolvedValue(Response.json({ received: true }));
});
describe("provider receiving entrypoint", () => {
  it("passes only normalized authenticated messages and verified camp context to the shared workflow", async () => {
    expect((await handleReceivingRequest(request(), "ses")).status).toBe(200);
    expect(mocks.commit).toHaveBeenCalledWith(
      { provider: "ses", messageId: "message-1" },
      {
        orgId: "org-1",
        hostname: "camp.playaos.app",
        inboundDomain: "updates.example.com",
        forwardingIntegrationId: "sender-1",
      },
    );
  });
  it("does not invoke a provider when receiving is disabled", async () => {
    mocks.load.mockRejectedValue(new ReceivingError("Inbound replies are not enabled", 503));
    expect((await handleReceivingRequest(request(), "ses")).status).toBe(503);
    expect(mocks.receive).not.toHaveBeenCalled();
  });
  it("does not commit on authentication failure", async () => {
    mocks.receive.mockRejectedValue(new ReceivingError("Invalid signature", 401));
    expect((await handleReceivingRequest(request(), "ses")).status).toBe(401);
    expect(mocks.commit).not.toHaveBeenCalled();
  });
  it("acknowledges authenticated subscription events without creating conversations", async () => {
    mocks.receive.mockResolvedValue(null);
    expect((await handleReceivingRequest(request(), "ses")).status).toBe(200);
    expect(mocks.commit).not.toHaveBeenCalled();
  });
  it("rejects oversized request bodies before provider I/O", async () => {
    expect((await handleReceivingRequest(request("x".repeat(262145)), "ses")).status).toBe(413);
    expect(mocks.receive).not.toHaveBeenCalled();
  });
  it("does not leak provider or credential errors", async () => {
    mocks.receive.mockRejectedValue(new Error("secret credential response"));
    const response = await handleReceivingRequest(request(), "ses");
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("secret");
  });
});
