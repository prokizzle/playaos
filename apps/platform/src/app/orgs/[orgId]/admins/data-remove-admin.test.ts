import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * playa-0i3qp.11.2.48: removeAdmin locks the target, the org's other super_admins and the target's
 * referees in one id-ordered pass (`lockProfilesForDelete`) before the delete, and re-checks under it.
 */

const { requireOrgAccess, lockProfilesForDelete, reads, calls } = vi.hoisted(() => ({
  requireOrgAccess: vi.fn(),
  lockProfilesForDelete: vi.fn(),
  reads: [] as unknown[][],
  calls: [] as string[],
}));

function readChain() {
  const rows = () => Promise.resolve(reads.shift() ?? []);
  const where = () => ({
    limit: () => {
      calls.push("read");
      return rows();
    },
    // biome-ignore lint/suspicious/noThenProperty: a drizzle query builder is awaitable without .limit().
    then: (resolve: (value: unknown[]) => unknown, reject: (error: unknown) => unknown) => {
      calls.push("read");
      return rows().then(resolve, reject);
    },
  });
  return { from: () => ({ where }) };
}

const tx = {
  select: () => readChain(),
  delete: () => ({
    where: async () => {
      calls.push("delete");
    },
  }),
};

vi.mock("@/lib/platform-auth", () => ({ requireOrgAccess }));
vi.mock("@playa-os/db", () => ({
  dbAdmin: { transaction: (fn: (t: typeof tx) => Promise<void>) => fn(tx) },
  profiles: {},
}));
vi.mock("drizzle-orm", () => ({
  and: vi.fn(),
  eq: vi.fn(),
  ne: vi.fn(),
  inArray: vi.fn(),
  desc: vi.fn(),
  asc: vi.fn(),
}));
vi.mock("@playa-os/portal-data/members/profile-delete-lock", () => ({ lockProfilesForDelete }));

import { ConflictError } from "@playa-os/portal-infra/errors/errors";

import { ADMIN_CHANGED_DURING_REMOVAL, removeAdmin, ValidationError } from "./data";

const ORG = "00000000-0000-4000-8000-000000000001";
const CALLER = "11111111-1111-4111-8111-111111111111";
const TARGET = "22222222-2222-4222-8222-222222222222";
const OTHER_SUPER = "33333333-3333-4333-8333-333333333333";

beforeEach(() => {
  vi.clearAllMocks();
  reads.length = 0;
  calls.length = 0;
  requireOrgAccess.mockResolvedValue({ id: ORG });
  lockProfilesForDelete.mockImplementation(async (_tx: unknown, _org: string, targets: string[]) => {
    calls.push("lock");
    return new Set(targets);
  });
});

describe("removeAdmin lock order (playa-0i3qp.11.2.48)", () => {
  it("locks an admin and its referees before the delete, with no super_admin set", async () => {
    reads.push([{ role: "admin" }], [{ role: "admin" }]);

    await removeAdmin(ORG, CALLER, TARGET);

    expect(lockProfilesForDelete).toHaveBeenCalledWith(tx, ORG, [TARGET], { alsoLock: [], alsoLockMode: "update" });
    expect(calls).toEqual(["read", "lock", "read", "delete"]);
  });

  it("locks a super_admin together with every super_admin, FOR UPDATE, in the same pass", async () => {
    const active = (id: string) => ({ id, role: "super_admin", status: "active" });
    reads.push(
      [{ role: "super_admin" }],
      [{ id: TARGET }, { id: OTHER_SUPER }],
      [{ role: "super_admin" }],
      [active(TARGET), active(OTHER_SUPER)],
    );

    await removeAdmin(ORG, CALLER, TARGET);

    expect(lockProfilesForDelete).toHaveBeenCalledWith(tx, ORG, [TARGET], {
      alsoLock: [TARGET, OTHER_SUPER],
      alsoLockMode: "update",
    });
    expect(calls).toEqual(["read", "read", "lock", "read", "read", "delete"]);
  });

  it("refuses to remove the last active super_admin, counted over the held rows", async () => {
    reads.push(
      [{ role: "super_admin" }],
      [{ id: TARGET }, { id: OTHER_SUPER }],
      [{ role: "super_admin" }],
      [
        { id: TARGET, role: "super_admin", status: "active" },
        { id: OTHER_SUPER, role: "super_admin", status: "invite_sent" },
      ],
    );

    await expect(removeAdmin(ORG, CALLER, TARGET)).rejects.toThrow(
      "Cannot remove or demote the last super admin of this organization",
    );
    expect(calls).not.toContain("delete");
  });

  it("refuses with ConflictError when the admin became a super_admin before the lock", async () => {
    reads.push([{ role: "admin" }], [{ role: "super_admin" }]);

    await expect(removeAdmin(ORG, CALLER, TARGET)).rejects.toThrow(new ConflictError(ADMIN_CHANGED_DURING_REMOVAL));
    expect(calls).not.toContain("delete");
  });

  it("refuses a profile that stopped being an admin under the lock", async () => {
    reads.push([{ role: "admin" }], [{ role: "member" }]);

    await expect(removeAdmin(ORG, CALLER, TARGET)).rejects.toBeInstanceOf(ValidationError);
    expect(calls).not.toContain("delete");
  });

  it("refuses a profile that is gone once locked", async () => {
    reads.push([{ role: "admin" }]);
    lockProfilesForDelete.mockResolvedValueOnce(new Set());

    await expect(removeAdmin(ORG, CALLER, TARGET)).rejects.toThrow("Profile not found in this organization");
    expect(calls).not.toContain("delete");
  });

  it("passes the lock's ConflictError through (a referral appeared mid-delete)", async () => {
    reads.push([{ role: "admin" }]);
    lockProfilesForDelete.mockRejectedValueOnce(new ConflictError("try again"));

    await expect(removeAdmin(ORG, CALLER, TARGET)).rejects.toBeInstanceOf(ConflictError);
    expect(calls).not.toContain("delete");
  });
});
