import { beforeEach, expect, it, vi } from "vitest";

const { findProfile, insert, values, findYear, account, authCreate, cap, lock, yearWrite } = vi.hoisted(() => ({
  findProfile: vi.fn(),
  insert: vi.fn(),
  values: vi.fn(),
  findYear: vi.fn(),
  account: vi.fn(),
  authCreate: vi.fn(),
  cap: vi.fn(),
  lock: vi.fn(),
  yearWrite: vi.fn(),
}));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));
vi.mock("@playa-os/db/plan-limits", () => ({ checkPlanLimit: cap }));
vi.mock("@playa-os/db/org-lock", () => ({ runWithOrgLock: lock }));
vi.mock("@playa-os/db/profile-status", () => ({
  isActiveProfileStatus: (s: string) => s === "active",
  isActiveAdminProfileStatus: (s: string) => s === "active",
}));
vi.mock("./account-by-email", () => ({ matchGlobalAccountByEmail: account }));
vi.mock("@playa-os/portal-infra/supabase/server", () => ({
  createServiceClient: () => ({ auth: { admin: { createUser: authCreate } } }),
}));
vi.mock("../participation/write", () => ({ writeParticipation: yearWrite }));
vi.mock("../email/client", () => ({ sendEmail: vi.fn() }));
const { createAdminMember } = await import("./admin-import");
const actor = { orgId: "org-a", profileId: "admin-a" };
const input = {
  firstName: "New",
  lastName: "Member",
  email: "NEW@example.com",
  role: "member" as const,
  status: "active" as const,
};
const tx = { query: { profiles: { findFirst: findProfile }, campYears: { findFirst: findYear } }, insert };
beforeEach(() => {
  vi.resetAllMocks();
  lock.mockImplementation(async (_org, fn) => fn(tx));
  findProfile
    .mockResolvedValueOnce({ id: actor.profileId, role: "admin", status: "active", adminRoles: [], isDeveloper: false })
    .mockResolvedValueOnce(undefined);
  insert.mockReturnValue({ values });
  values.mockResolvedValue(undefined);
  account.mockResolvedValue({ kind: "match", row: { id: "existing-global-auth", email: "new@example.com" } });
  findYear.mockResolvedValue({ year: 2024 });
});
it("reuses an existing global account without creating or deleting shared auth identity", async () => {
  await createAdminMember(actor, input);
  expect(lock).toHaveBeenCalledWith("org-a", expect.any(Function));
  expect(authCreate).not.toHaveBeenCalled();
  expect(values).toHaveBeenCalledWith(
    expect.objectContaining({ orgId: "org-a", supabaseUserId: "existing-global-auth", email: "new@example.com" }),
  );
});
it("checks plan capacity before creating a new auth user", async () => {
  cap.mockRejectedValue(new Error("Member limit"));
  account.mockResolvedValue({ kind: "none" });
  await expect(createAdminMember(actor, input)).rejects.toThrow("Member limit");
  expect(authCreate).not.toHaveBeenCalled();
  expect(insert).not.toHaveBeenCalled();
});
it("refuses ambiguous shared identity and unauthorized admin grants", async () => {
  account.mockResolvedValue({ kind: "ambiguous" });
  await expect(createAdminMember(actor, input)).rejects.toThrow("multiple auth");
  expect(insert).not.toHaveBeenCalled();
});
it("rejects importing elevated roles before auth work", async () => {
  await expect(createAdminMember(actor, { ...input, role: "super_admin" })).rejects.toThrow("super admin");
  expect(account).not.toHaveBeenCalled();
  expect(authCreate).not.toHaveBeenCalled();
});
it("writes explicit attendance year in the same transaction", async () => {
  const id = await createAdminMember(actor, input, { year: 2024, attendingThisYear: false });
  expect(yearWrite).toHaveBeenCalledWith(
    tx,
    { orgId: "org-a", profileId: id, scope: { year: 2024 } },
    { attendanceResponse: "not_attending" },
    { create: false },
  );
});
