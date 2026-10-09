import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ auth: vi.fn(), promote: vi.fn(), invalidate: vi.fn() }));
vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: m.auth }));
vi.mock("@playa-os/portal-data/members/accounts-promote-to-active", () => ({ promoteToActive: m.promote }));
vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { adminProfiles: m.invalidate, adminAccounts: m.invalidate },
}));

import { promoteToActive } from "./promote-to-active";

beforeEach(() => {
  vi.clearAllMocks();
  m.auth.mockResolvedValue({ orgId: "org" });
});
it("uses shared active-year promotion through verified admin organization", async () => {
  m.promote.mockResolvedValue({ promoted: 1 });
  expect(await promoteToActive(["profile"])).toEqual({ promoted: 1 });
  expect(m.promote).toHaveBeenCalledWith("org", ["profile"]);
  expect(m.invalidate).toHaveBeenCalledTimes(2);
});
it("propagates promotion failure without reporting success", async () => {
  m.promote.mockRejectedValue(new Error("active camp year"));
  await expect(promoteToActive(["profile"])).rejects.toThrow("active camp year");
  expect(m.invalidate).not.toHaveBeenCalled();
});
