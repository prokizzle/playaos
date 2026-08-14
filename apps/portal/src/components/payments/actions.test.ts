import { beforeEach, describe, expect, it, vi } from "vitest";

const mockRequireOrgContext = vi.hoisted(() => vi.fn());

vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: mockRequireOrgContext,
}));

import { getCheckoutEmail } from "./actions";

describe("getCheckoutEmail", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns profiles.email from the org context", async () => {
    mockRequireOrgContext.mockResolvedValue({ email: "member@example.com" });
    expect(await getCheckoutEmail()).toBe("member@example.com");
  });

  it("returns null when the profile has no email on file", async () => {
    mockRequireOrgContext.mockResolvedValue({ email: null });
    expect(await getCheckoutEmail()).toBeNull();
  });
});
