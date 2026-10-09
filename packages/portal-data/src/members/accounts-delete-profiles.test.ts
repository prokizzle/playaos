import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ rows: [] as unknown[], remove: vi.fn(), execute: vi.fn() }));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    transaction: (run: (tx: unknown) => unknown) =>
      run({
        execute: m.execute,
        select: () => ({ from: () => ({ where: () => ({ for: async () => m.rows }) }) }),
        delete: () => ({ where: m.remove }),
      }),
  },
}));
vi.mock("@playa-os/db/schema", () => ({
  profiles: { id: "id", orgId: "org", supabaseUserId: "auth", firstName: "first", lastName: "last", role: "role" },
}));
vi.mock("drizzle-orm", () => ({
  eq: (...a: unknown[]) => a,
  and: (...a: unknown[]) => a,
  inArray: (...a: unknown[]) => a,
  isNull: (a: unknown) => a,
  sql: Object.assign((strings: TemplateStringsArray, ...values: unknown[]) => ({ strings: [...strings], values }), {
    identifier: (name: string) => name,
    join: (values: unknown[]) => values,
  }),
}));

import { deleteProfiles } from "./accounts-delete-profiles";

beforeEach(() => {
  vi.clearAllMocks();
  m.rows = [];
  m.execute.mockReset();
  m.execute.mockResolvedValue([]);
  m.remove.mockReturnValue({ returning: async () => m.rows });
});
it("rejects whole batch if any profile is foreign, linked, named or superadmin", async () => {
  m.rows = [{ id: "eligible" }];
  await expect(deleteProfiles("org", ["eligible", "ineligible"])).rejects.toThrow("Only unclaimed");
  expect(m.remove).not.toHaveBeenCalled();
});
it("deletes only complete locked eligible tenant batch and never calls global Auth", async () => {
  m.rows = [{ id: "eligible" }];
  expect(await deleteProfiles("org", ["eligible", "eligible"])).toEqual({ deleted: 1 });
  expect(m.remove).toHaveBeenCalledWith(expect.arrayContaining([["org", "org"], ["id", ["eligible"]], "auth"]));
});

it.each(["document_signatures", "applications", "member_camp_years", "dues_payments"])(
  "rejects deletion with preserved %s history",
  async (table) => {
    m.rows = [{ id: "eligible" }];
    m.execute
      .mockResolvedValueOnce([{ table_name: table, column_name: "user_id", has_org: true }])
      .mockResolvedValueOnce([{ count: 1 }]);
    await expect(deleteProfiles("org", ["eligible"])).rejects.toThrow(table);
    expect(m.remove).not.toHaveBeenCalled();
  },
);
