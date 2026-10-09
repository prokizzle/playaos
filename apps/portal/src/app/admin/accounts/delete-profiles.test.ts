import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ auth: vi.fn(), remove: vi.fn(), invalidate: vi.fn() }));
vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: m.auth }));
vi.mock("@playa-os/portal-data/members/accounts-delete-profiles", () => ({ deleteProfiles: m.remove }));
vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { adminProfiles: m.invalidate, adminAccounts: m.invalidate },
}));

import { deleteProfiles } from "./delete-profiles";

beforeEach(() => {
  vi.clearAllMocks();
  m.auth.mockResolvedValue({ orgId: "org" });
});
it("uses verified camp and shared dependent-history policy", async () => {
  m.remove.mockResolvedValue({ deleted: 1 });
  expect(await deleteProfiles(["orphan"])).toEqual({ deleted: 1 });
  expect(m.remove).toHaveBeenCalledWith("org", ["orphan"]);
});
it("preserves dependent history on conflict without reporting success", async () => {
  m.remove.mockRejectedValue(new Error("document_signatures"));
  await expect(deleteProfiles(["orphan"])).rejects.toThrow("document_signatures");
  expect(m.invalidate).not.toHaveBeenCalled();
});
