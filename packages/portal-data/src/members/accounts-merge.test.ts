import { beforeEach, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({
  profiles: [] as unknown[],
  execute: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  audit: vi.fn(),
  lock: vi.fn(),
  flag: vi.fn(),
}));
vi.mock("./profile-delete-lock", () => ({ lockProfilesForDelete: fake.lock }));
vi.mock("@playa-os/db", () => ({ flagLegacyMirrorWrite: fake.flag }));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    transaction: async (run: (tx: unknown) => unknown) =>
      run({
        select: () => ({ from: () => ({ where: async () => fake.profiles }) }),
        execute: fake.execute,
        update: () => ({ set: fake.update }),
        delete: () => ({ where: fake.remove }),
        insert: () => ({ values: fake.audit }),
      }),
  },
}));
vi.mock("@playa-os/db/schema", () => ({ profiles: { id: "id", orgId: "org", role: "role" }, accountMergeLogs: {} }));
vi.mock("drizzle-orm", () => {
  const sql = Object.assign(
    (strings: TemplateStringsArray, ...values: unknown[]) => ({ strings: [...strings], values }),
    { identifier: (value: string) => value },
  );
  return { sql, eq: (...a: unknown[]) => a, and: (...a: unknown[]) => a, inArray: (...a: unknown[]) => a };
});

import { mergeCampProfiles } from "./accounts-merge";

beforeEach(() => {
  vi.clearAllMocks();
  fake.profiles = [];
  // clearAllMocks keeps mockResolvedValueOnce queues; reset so no test inherits another's.
  fake.execute.mockReset();
  fake.execute.mockResolvedValue([]);
  fake.lock.mockResolvedValue(new Set());
});
it("rejects cross-org/missing profile before deleting anything", async () => {
  fake.profiles = [{ id: "primary" }];
  await expect(mergeCampProfiles("org", "actor", "primary", "foreign")).rejects.toThrow("not found");
  expect(fake.remove).not.toHaveBeenCalled();
});
it("refuses merging two different authenticated accounts without touching global identity", async () => {
  fake.profiles = [
    { id: "primary", supabaseUserId: "auth-a" },
    { id: "duplicate", supabaseUserId: "auth-b" },
  ];
  await expect(mergeCampProfiles("org", "actor", "primary", "duplicate")).rejects.toThrow("different sign-in accounts");
  expect(fake.execute).not.toHaveBeenCalled();
});
it("cannot remove the acting administrator", async () => {
  await expect(mergeCampProfiles("org", "duplicate", "primary", "duplicate")).rejects.toThrow("own profile");
});
it("refuses loss of dependent camp history rather than cascading it", async () => {
  fake.profiles = [
    { id: "primary", role: "member", supabaseUserId: null },
    { id: "duplicate", role: "member", supabaseUserId: null },
  ];
  fake.execute
    .mockResolvedValueOnce([{ table_name: "document_signatures", column_name: "user_id", has_org: true }])
    .mockResolvedValueOnce([{ count: 1 }]);
  await expect(mergeCampProfiles("org", "actor", "primary", "duplicate")).rejects.toThrow("document_signatures");
  expect(fake.remove).not.toHaveBeenCalled();
});

it("blocks profile merges that would cascade-delete event participation", async () => {
  fake.profiles = [
    { id: "primary", role: "member" },
    { id: "duplicate", role: "member" },
  ];
  fake.execute
    .mockResolvedValueOnce([{ table_name: "event_participations", column_name: "profile_id", has_org: true }])
    .mockResolvedValueOnce([{ count: 1, foreign_count: 0 }]);
  await expect(mergeCampProfiles("org", "actor", "primary", "duplicate")).rejects.toThrow("event_participations");
  expect(fake.remove).not.toHaveBeenCalled();
});

it("rejects cross-camp dependent references even when the profile itself belongs to the camp", async () => {
  fake.profiles = [
    { id: "primary", role: "member" },
    { id: "duplicate", role: "member" },
  ];
  fake.execute
    .mockResolvedValueOnce([{ table_name: "dues_payments", column_name: "user_id", has_org: true }])
    .mockResolvedValueOnce([{ count: 1, foreign_count: 1 }]);
  await expect(mergeCampProfiles("org", "actor", "primary", "duplicate")).rejects.toThrow("another camp");
  expect(fake.remove).not.toHaveBeenCalled();
});
it("keeps superadmin as primary", async () => {
  fake.profiles = [
    { id: "primary", role: "member" },
    { id: "duplicate", role: "super_admin" },
  ];
  await expect(mergeCampProfiles("org", "actor", "primary", "duplicate")).rejects.toThrow("super admin");
  expect(fake.remove).not.toHaveBeenCalled();
});
it("merges a simple camp duplicate with an atomic audit receipt and no auth deletion", async () => {
  fake.profiles = [
    { id: "primary", role: "member", supabaseUserId: null },
    { id: "duplicate", role: "member", supabaseUserId: null, email: "duplicate@example.com" },
  ];
  expect(await mergeCampProfiles("org", "actor", "primary", "duplicate")).toEqual({
    authTransferred: false,
    primaryProfileId: "primary",
    mergedProfileEmail: "duplicate@example.com",
  });
  expect(fake.audit).toHaveBeenCalledWith(
    expect.objectContaining({
      orgId: "org",
      mergedBy: "actor",
      details: expect.objectContaining({ globalIdentityChanged: false }),
    }),
  );
  expect(fake.remove).toHaveBeenCalledOnce();
});

it("locks the duplicate, its referees and the survivor in one pass before reading them", async () => {
  fake.profiles = [{ id: "primary" }];
  await expect(mergeCampProfiles("org", "actor", "primary", "duplicate")).rejects.toThrow("not found");
  expect(fake.lock).toHaveBeenCalledWith(expect.anything(), "org", ["duplicate"], {
    alsoLock: ["primary"],
    alsoLockMode: "update",
  });
});

it("flags the transaction before moving member_camp_years rows, and only for that table (playa-0i3qp.11.5.10)", async () => {
  fake.profiles = [
    { id: "primary", role: "member", supabaseUserId: null },
    { id: "duplicate", role: "member", supabaseUserId: null },
  ];
  fake.execute
    .mockResolvedValueOnce([
      { table_name: "applications", column_name: "user_id", has_org: true },
      { table_name: "member_camp_years", column_name: "user_id", has_org: true },
    ])
    .mockResolvedValueOnce([{ count: 1, foreign_count: 0 }])
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([{ count: 1, foreign_count: 0 }])
    .mockResolvedValueOnce([]);
  await mergeCampProfiles("org", "actor", "primary", "duplicate");
  expect(fake.flag).toHaveBeenCalledOnce();
  const moves = fake.execute.mock.calls
    .map(([query], index) => ({ index, text: (query as { strings: string[] }).strings.join("?") }))
    .filter((call) => call.text.startsWith("update "));
  expect(moves).toHaveLength(2);
  const [applicationsMove, campYearsMove] = moves;
  const flaggedAt = fake.flag.mock.invocationCallOrder[0] ?? 0;
  expect(fake.execute.mock.invocationCallOrder[applicationsMove?.index ?? 0]).toBeLessThan(flaggedAt);
  expect(flaggedAt).toBeLessThan(fake.execute.mock.invocationCallOrder[campYearsMove?.index ?? 0] ?? 0);
});
