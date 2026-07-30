import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  sendPlatformEmail: vi.fn(),
  getCampBranding: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("./send-platform-email", () => ({ sendPlatformEmail: mocks.sendPlatformEmail }));
vi.mock("../config/camp", () => ({ getCampBranding: mocks.getCampBranding }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: mocks.logError, logInfo: vi.fn() }));
vi.mock("./templates/support-request", () => ({ SupportRequestEmail: () => null }));

import { getSupportContactEmail, sendSupportRequestEmail } from "./support-request";

const INPUT = {
  name: "Ada",
  email: "ada@example.com",
  subject: "Cannot sign in",
  message: "Redirect loop on sign-in.",
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.sendPlatformEmail.mockResolvedValue({ success: true });
  mocks.getCampBranding.mockReturnValue({ contactEmail: "support@playaos.app" });
});

describe("sendSupportRequestEmail", () => {
  it("sends to the configured contact address with the requester as replyTo", async () => {
    const result = await sendSupportRequestEmail(INPUT);

    expect(result).toEqual({ success: true });
    expect(mocks.sendPlatformEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "support@playaos.app",
        subject: "[Support] Cannot sign in",
        // The whole point: a reply reaches the requester, not our own from-address.
        replyTo: "ada@example.com",
      }),
    );
  });

  it.each([
    ["the placeholder", "info@example.com"],
    ["an empty value", ""],
  ])("refuses to send when CONTACT_EMAIL is %s", async (_label, contactEmail) => {
    mocks.getCampBranding.mockReturnValue({ contactEmail });

    const result = await sendSupportRequestEmail(INPUT);

    // Delivering to the placeholder would report success to the visitor while the message went
    // to a domain we do not own — a silent hole on any deploy that forgot the env var.
    expect(result.success).toBe(false);
    expect(mocks.sendPlatformEmail).not.toHaveBeenCalled();
    // And it must be visible to us, not just to the visitor.
    expect(mocks.logError).toHaveBeenCalled();
  });

  it("does not tell the visitor the address is misconfigured", async () => {
    mocks.getCampBranding.mockReturnValue({ contactEmail: "info@example.com" });

    const result = await sendSupportRequestEmail(INPUT);

    if (!result.success) {
      expect(result.error).not.toMatch(/CONTACT_EMAIL|example\.com|placeholder/i);
    }
  });
});

describe("getSupportContactEmail", () => {
  it("returns the configured address", () => {
    mocks.getCampBranding.mockReturnValue({ contactEmail: "support@playaos.app" });
    expect(getSupportContactEmail()).toBe("support@playaos.app");
  });

  it.each([
    ["the placeholder", "info@example.com"],
    ["an empty value", ""],
  ])("returns null for %s", (_label, contactEmail) => {
    mocks.getCampBranding.mockReturnValue({ contactEmail });
    // The page renders its mailto: link off this, so a non-null placeholder would put a dead
    // address in front of every visitor.
    expect(getSupportContactEmail()).toBeNull();
  });
});
