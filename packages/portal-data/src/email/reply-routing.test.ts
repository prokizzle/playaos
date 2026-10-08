import { afterEach, describe, expect, it, vi } from "vitest";

import { applicationReplyAddress } from "./reply-routing";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("applicationReplyAddress", () => {
  it("routes replies through the global inbound domain", () => {
    vi.stubEnv("RESEND_INBOUND_DOMAIN", " inbound.example.com ");
    expect(applicationReplyAddress("app-1")).toBe("reply-app-1@inbound.example.com");
  });

  it("returns null rather than a malformed address when unconfigured", () => {
    vi.stubEnv("RESEND_INBOUND_DOMAIN", "");
    expect(applicationReplyAddress("app-1")).toBeNull();
  });
});
