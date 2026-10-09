import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ auth: vi.fn(), merge: vi.fn(), invalidate: vi.fn() }));
vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: m.auth }));
vi.mock("@playa-os/portal-data/members/accounts-merge", () => ({ mergeCampProfiles: m.merge }));
vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { adminProfiles: m.invalidate, adminAccounts: m.invalidate },
}));

import { mergeAccounts } from "./merge-accounts";

beforeEach(() => {
  vi.clearAllMocks();
  m.auth.mockResolvedValue({ orgId: "org", profileId: "actor" });
});
it("delegates the verified tenant and actor to the shared safe merge policy", async () => {
  const receipt = { authTransferred: false, primaryProfileId: "primary", mergedProfileEmail: "duplicate@example.com" };
  m.merge.mockResolvedValue(receipt);
  expect(await mergeAccounts("primary", "duplicate")).toEqual(receipt);
  expect(m.merge).toHaveBeenCalledWith("org", "actor", "primary", "duplicate");
  expect(m.invalidate).toHaveBeenCalledTimes(2);
});
it("never invalidates or reports success when safe merge conflicts", async () => {
  m.merge.mockRejectedValue(new Error("different sign-in accounts"));
  await expect(mergeAccounts("primary", "duplicate")).rejects.toThrow("different sign-in");
  expect(m.invalidate).not.toHaveBeenCalled();
});
it("refuses before domain writes when admin context fails", async () => {
  m.auth.mockRejectedValue(new Error("Forbidden"));
  await expect(mergeAccounts("primary", "duplicate")).rejects.toThrow("Forbidden");
  expect(m.merge).not.toHaveBeenCalled();
});
