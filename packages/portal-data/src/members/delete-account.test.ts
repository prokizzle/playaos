import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  transaction: vi.fn(),
  remove: vi.fn(),
  deleteUser: vi.fn(),
  completed: false,
}));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { transaction: mocks.transaction, execute: mocks.execute } }));
vi.mock("@playa-os/portal-infra/supabase/server", () => ({
  createServiceClient: () => ({
    storage: { from: () => ({ remove: mocks.remove }) },
    auth: { admin: { deleteUser: mocks.deleteUser } },
  }),
}));

import { deleteOwnAccount } from "./delete-account";

const USER = "00000000-0000-4000-8000-000000000001";
const PROFILE = "00000000-0000-4000-8000-000000000002";
const ORG = "00000000-0000-4000-8000-000000000003";
const dialect = new PgDialect();
const queryText = (query: SQL) => dialect.sqlToQuery(query).sql;

describe("global self-service account deletion", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.completed = false;
    mocks.transaction.mockImplementation(async (fn) => fn({ execute: mocks.execute }));
    mocks.execute.mockImplementation(async (query: SQL) => {
      const text = queryText(query);
      if (text.includes("AS completed")) return [{ completed: mocks.completed }];
      if (text.includes("SELECT p.id"))
        return [{ id: PROFILE, org_id: ORG, role: "member", email: "member@example.com" }];
      if (text.includes("SELECT bucket_id")) return [{ bucket_id: "photos", name: `${PROFILE}/avatar.jpg` }];
      return [];
    });
    mocks.remove.mockResolvedValue({ error: null });
    mocks.deleteUser.mockResolvedValue({ error: null });
  });
  it("rejects an invalid identity without performing cleanup", async () => {
    await expect(deleteOwnAccount("")).rejects.toThrow("authenticated");
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
  it("refuses an unavailable marker table before any Storage or Auth deletion", async () => {
    mocks.execute.mockImplementation(async (query: SQL) => {
      if (queryText(query).includes("public.account_deletions")) {
        throw Object.assign(new Error('relation "public.account_deletions" does not exist'), { code: "42P01" });
      }
      return [];
    });
    await expect(deleteOwnAccount(USER)).rejects.toThrow("No cleanup was started");
    expect(mocks.execute.mock.calls.some(([query]) => queryText(query).includes("public.account_deletions"))).toBe(
      true,
    );
    expect(mocks.execute.mock.calls.some(([query]) => queryText(query).includes("SELECT bucket_id"))).toBe(false);
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(mocks.deleteUser).not.toHaveBeenCalled();
  });
  it("removes owned storage, cleans every membership, then deletes the actual global Auth user", async () => {
    const result = await deleteOwnAccount(USER);
    expect(result).toEqual({ deleted: true, membershipsRemoved: 1 });
    expect(mocks.remove).toHaveBeenCalledWith([`${PROFILE}/avatar.jpg`]);
    expect(mocks.deleteUser).toHaveBeenCalledWith(USER);
    const queries = mocks.execute.mock.calls.map(([query]) => queryText(query));
    expect(queries.some((text) => text.includes("DELETE FROM public.global_accounts"))).toBe(true);
    expect(queries.some((text) => text.includes("DELETE FROM public.profiles"))).toBe(false);
    expect(queries.some((text) => text.includes("DELETE FROM public.dues_payments"))).toBe(false);
    expect(queries.some((text) => text.includes("DELETE FROM public.camp_participation_details"))).toBe(true);
    expect(queries.some((text) => text.includes("DELETE FROM public.work_weekend_participation_details"))).toBe(true);
    expect(queries.some((text) => text.includes("UPDATE public.event_participations SET attendance_response"))).toBe(
      true,
    );
    expect(mocks.transaction.mock.invocationCallOrder[0]).toBeLessThan(mocks.deleteUser.mock.invocationCallOrder[0]);
  });
  it("removes imported service-owned profile photos before erasing their pointers", async () => {
    const key = `${ORG}/migration/profiles/${PROFILE}/profilePhotoPath/avatar.jpg`;
    mocks.execute.mockImplementation(async (query: SQL) => {
      const text = queryText(query);
      if (text.includes("SELECT p.id")) return [{ id: PROFILE, org_id: ORG, email: null }];
      if (text.includes("SELECT bucket_id")) {
        expect(text).toContain("split_part(s.name, '/', 4) = p.id::text");
        expect(text).toContain("split_part(s.name, '/', 1) = p.org_id::text");
        return [{ bucket_id: "photos", name: key }];
      }
      return [];
    });
    await deleteOwnAccount(USER);
    expect(mocks.remove).toHaveBeenCalledWith([key]);
  });
  it("refuses a running photo archive before cleanup can race it", async () => {
    mocks.execute.mockImplementation(async (query: SQL) =>
      queryText(query).includes("SELECT j.id") ? [{ id: "export" }] : [],
    );
    await expect(deleteOwnAccount(USER)).rejects.toThrow("photo export");
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(mocks.deleteUser).not.toHaveBeenCalled();
  });
  it("only counts approved or active administrators as replacements", async () => {
    await deleteOwnAccount(USER);
    const guard = mocks.execute.mock.calls
      .map(([query]) => queryText(query))
      .find((text) => text.includes("SELECT o.name"));
    expect(guard).toContain("other.status IN ('approved', 'active')");
    expect(guard).not.toContain("other.status NOT IN");
  });
  it("blocks an organization owner before storage or auth destruction", async () => {
    mocks.execute.mockImplementation(async (query: SQL) =>
      queryText(query).includes("owner_supabase_user_id") ? [{ name: "Other camp" }] : [],
    );
    await expect(deleteOwnAccount(USER)).rejects.toThrow("Transfer ownership");
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(mocks.deleteUser).not.toHaveBeenCalled();
  });
  it("blocks the last active administrator in any camp", async () => {
    mocks.execute.mockImplementation(async (query: SQL) =>
      queryText(query).includes("NOT EXISTS") ? [{ name: "Other camp" }] : [],
    );
    await expect(deleteOwnAccount(USER)).rejects.toThrow("another active administrator");
    expect(mocks.deleteUser).not.toHaveBeenCalled();
  });
  it("fails visibly on storage failure and leaves Auth intact", async () => {
    mocks.remove.mockResolvedValue({ error: { message: "unavailable" } });
    await expect(deleteOwnAccount(USER)).rejects.toThrow("not complete");
    expect(mocks.deleteUser).not.toHaveBeenCalled();
  });
  it("does not delete Auth when database cleanup fails", async () => {
    mocks.transaction.mockRejectedValue(new Error("database unavailable"));
    await expect(deleteOwnAccount(USER)).rejects.toThrow("not complete");
    expect(mocks.deleteUser).not.toHaveBeenCalled();
  });
  it("reports database failure after storage removal without deleting Auth", async () => {
    mocks.transaction
      .mockImplementationOnce(async (run) => run({ execute: mocks.execute }))
      .mockRejectedValueOnce(new Error("DB cleanup failed"));
    await expect(deleteOwnAccount(USER)).rejects.toThrow("Some personal files may already be removed");
    expect(mocks.remove).toHaveBeenCalled();
    expect(mocks.deleteUser).not.toHaveBeenCalled();
  });
  it("reports partial cleanup and permits an authenticated retry when Auth deletion fails", async () => {
    mocks.deleteUser.mockResolvedValueOnce({ error: { message: "Auth unavailable" } });
    await expect(deleteOwnAccount(USER)).rejects.toThrow("Retry");
    expect(await deleteOwnAccount(USER)).toEqual({ deleted: true, membershipsRemoved: 1 });
  });
  it.each(["returned", "thrown"])("recognizes deletion committed before a %s Auth transport error", async (kind) => {
    mocks.deleteUser.mockImplementationOnce(async () => {
      mocks.completed = true;
      if (kind === "thrown") throw new Error("Response lost");
      return { error: new Error("Response lost") };
    });
    expect(await deleteOwnAccount(USER)).toEqual({ deleted: true, membershipsRemoved: 1 });
  });

  it("keeps an ambiguous result unconfirmed when completion lookup fails", async () => {
    mocks.deleteUser.mockRejectedValueOnce(new Error("Response lost"));
    mocks.execute.mockImplementation(async (query: SQL) => {
      const text = queryText(query);
      if (text.includes("AS completed")) throw new Error("Database unavailable");
      if (text.includes("SELECT p.id")) return [{ id: PROFILE, org_id: ORG, email: null }];
      return [];
    });
    await expect(deleteOwnAccount(USER)).rejects.toThrow("could not be confirmed");
  });

  it("cleans all camps with each personal query bound to its own profile and org", async () => {
    mocks.execute.mockImplementation(async (query: SQL) =>
      queryText(query).includes("SELECT p.id")
        ? [
            { id: PROFILE, org_id: ORG, role: "member", email: null },
            {
              id: "00000000-0000-4000-8000-000000000004",
              org_id: "00000000-0000-4000-8000-000000000005",
              role: "member",
              email: null,
            },
          ]
        : [],
    );
    expect((await deleteOwnAccount(USER)).membershipsRemoved).toBe(2);
    const deletions = mocks.execute.mock.calls
      .map(([query]) => dialect.sqlToQuery(query))
      .filter(({ sql }) => sql.includes('DELETE FROM public."phone_verifications"'));
    expect(deletions).toHaveLength(2);
    expect(deletions[0].params).toEqual([PROFILE, ORG]);
  });
});
