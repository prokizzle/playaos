import { describe, expect, it, vi } from "vitest";

const { requireOrgAccess, adminsRows } = vi.hoisted(() => ({
  requireOrgAccess: vi.fn(),
  adminsRows: vi.fn(),
}));

vi.mock("@/lib/platform-auth", () => ({ requireOrgAccess }));
vi.mock("@playa-os/db", () => ({
  dbAdmin: {
    select: vi.fn(() => ({ from: vi.fn(() => ({ where: vi.fn(() => ({ orderBy: vi.fn(() => adminsRows()) })) })) })),
  },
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
vi.mock("@playa-os/portal-data/members/profile-delete-lock", () => ({ lockProfilesForDelete: vi.fn() }));

import { changeAdminRole, listOrgAdmins, NotAuthorizedError } from "./data";

const ORG = "00000000-0000-4000-8000-000000000001";
const CALLER = "11111111-1111-4111-8111-111111111111";

describe("listOrgAdmins", () => {
  it("returns admin + super_admin rows", async () => {
    adminsRows.mockResolvedValue([{ id: "p1", role: "super_admin" }]);
    expect(await listOrgAdmins(ORG)).toEqual([{ id: "p1", role: "super_admin" }]);
  });
});

describe("changeAdminRole authz", () => {
  it("throws NotAuthorizedError when requireOrgAccess returns null", async () => {
    requireOrgAccess.mockResolvedValue(null);
    await expect(changeAdminRole(ORG, CALLER, "p2", "admin")).rejects.toBeInstanceOf(NotAuthorizedError);
  });
});
