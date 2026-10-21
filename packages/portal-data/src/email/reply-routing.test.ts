import { afterEach, describe, expect, it, vi } from "vitest";

const org = vi.hoisted(() => vi.fn());
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { query: { organizations: { findFirst: org } } } }));

import { applicationReplyAddress, getOrgApplicationReplyAddress } from "./reply-routing";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("applicationReplyAddress", () => {
  it("reuses the existing invitation transaction for the camp domain lookup", async () => {
    vi.stubEnv("RESEND_INBOUND_DOMAIN", "legacy.example.com");
    org.mockClear();
    const findFirst = vi.fn().mockResolvedValue({ settings: {} });
    const database = { query: { organizations: { findFirst } } } as unknown as Parameters<
      typeof getOrgApplicationReplyAddress
    >[2];
    expect(await getOrgApplicationReplyAddress("org-1", "app-1", database)).toBe("reply-app-1@legacy.example.com");
    expect(findFirst).toHaveBeenCalledOnce();
    expect(org).not.toHaveBeenCalled();
  });
  it("uses the camp-selected receiving domain instead of the global Resend domain", async () => {
    vi.stubEnv("RESEND_INBOUND_DOMAIN", "legacy.example.com");
    org.mockResolvedValue({
      settings: {
        emailReceiving: {
          enabled: true,
          provider: "ses",
          inboundDomain: "updates.example.com",
          integrationId: "11111111-1111-4111-8111-111111111111",
          forwardingIntegrationId: "11111111-1111-4111-8111-111111111111",
        },
      },
    });
    expect(await getOrgApplicationReplyAddress("org-1", "app-1")).toBe("reply-app-1@updates.example.com");
  });
  it("does not fall back to legacy routing when an explicit configuration is invalid", async () => {
    vi.stubEnv("RESEND_INBOUND_DOMAIN", "legacy.example.com");
    org.mockResolvedValue({ settings: { emailReceiving: { provider: "ses" } } });
    await expect(getOrgApplicationReplyAddress("org-1", "app-1")).rejects.toThrow("Invalid camp");
  });
  it("does not advertise a legacy route when camp receiving is explicitly disabled", async () => {
    vi.stubEnv("RESEND_INBOUND_DOMAIN", "legacy.example.com");
    org.mockResolvedValue({
      settings: {
        emailReceiving: {
          enabled: false,
          provider: "ses",
          inboundDomain: "updates.example.com",
          integrationId: "11111111-1111-4111-8111-111111111111",
          forwardingIntegrationId: "11111111-1111-4111-8111-111111111111",
        },
      },
    });
    await expect(getOrgApplicationReplyAddress("org-1", "app-1")).rejects.toThrow("not enabled");
  });
  it("routes replies through the global inbound domain", () => {
    vi.stubEnv("RESEND_INBOUND_DOMAIN", " inbound.example.com ");
    expect(applicationReplyAddress("app-1")).toBe("reply-app-1@inbound.example.com");
  });

  it("returns null rather than a malformed address when unconfigured", () => {
    vi.stubEnv("RESEND_INBOUND_DOMAIN", "");
    expect(applicationReplyAddress("app-1")).toBeNull();
  });
});
