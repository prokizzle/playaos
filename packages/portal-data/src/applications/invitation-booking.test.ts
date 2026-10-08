import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ links: vi.fn(), tokens: vi.fn(), create: vi.fn() }));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { query: { bookingLinks: { findMany: mocks.links }, interviewBookingTokens: { findMany: mocks.tokens } } },
}));
vi.mock("../scheduling/tokens", () => ({ createBookingToken: mocks.create }));

import { getInvitationBookingUrl } from "./invitation-booking";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.links.mockResolvedValue([
    { id: "other", slug: "general" },
    { id: "interview", slug: "interview" },
  ]);
  mocks.tokens.mockResolvedValue([]);
  mocks.create.mockResolvedValue({ token: "opaque" });
});
describe("invitation booking capabilities", () => {
  it("creates a durable opaque token for the camp interview link", async () => {
    expect(await getInvitationBookingUrl("org", "app", "https://waffles.example")).toBe(
      "https://waffles.example/schedule/opaque",
    );
    expect(mocks.create).toHaveBeenCalledWith(
      expect.anything(),
      "org",
      expect.objectContaining({ applicationId: "app", bookingLinkId: "interview", expiresAt: expect.any(String) }),
    );
  });
  it("reuses a committed valid token after a later application rollback", async () => {
    mocks.tokens.mockResolvedValue([{ token: "existing", expiresAt: null }]);
    expect(await getInvitationBookingUrl("org", "app", "https://camp.example")).toBe(
      "https://camp.example/schedule/existing",
    );
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("fails before delivery when scheduling is not configured", async () => {
    mocks.links.mockResolvedValue([]);
    await expect(getInvitationBookingUrl("org", "app", "https://camp.example")).rejects.toThrow("Configure");
    expect(mocks.create).not.toHaveBeenCalled();
  });
});
