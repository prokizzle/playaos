import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { select } = vi.hoisted(() => ({ select: vi.fn() }));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { select } }));
vi.mock("../settings/camp-year-lifecycle-reads", () => ({ getActiveYear: vi.fn().mockResolvedValue({ year: 2027 }) }));
const { getMemberShelterPage } = await import("./member-page");
function query(rows: unknown[]) {
  const chain = {
    from: vi.fn(),
    where: vi.fn(),
    innerJoin: vi.fn(),
    orderBy: vi.fn(),
    // biome-ignore lint/suspicious/noThenProperty: Drizzle query is thenable
    then: (resolve: (value: unknown) => void) => resolve(rows),
  };
  for (const method of [chain.from, chain.where, chain.innerJoin, chain.orderBy]) method.mockReturnValue(chain);
  return chain;
}
const shelter = {
  id: "s1",
  name: "Tent",
  shelterType: "tent",
  ownerUserId: "owner",
  maxOccupants: 3,
  rvLengthFt: null,
  rvAmperage: null,
  shelterLengthFt: "10.5",
  shelterWidthFt: "8",
  shelterHeightFt: "6",
  needsPower: false,
  needsPumping: false,
  shelterDescription: null,
};
beforeEach(() => select.mockReset());
describe("member shelter page", () => {
  it("returns self assignments and invitations separately with numeric dimensions and no contact fields", async () => {
    const shelters = query([shelter]);
    const assignments = query([
      { id: "a1", shelterId: "s1", userId: "owner", isOwner: true, status: "confirmed", name: "Owner" },
      { id: "a2", shelterId: "s1", userId: "self", isOwner: false, status: "invited", name: "Self" },
      { id: "a3", shelterId: "s1", userId: "other", isOwner: false, status: "invited", name: "Other" },
    ]);
    const owners = query([{ id: "owner", name: "Owner" }]);
    select.mockReturnValueOnce(shelters).mockReturnValueOnce(assignments).mockReturnValueOnce(owners);
    const page = await getMemberShelterPage({ orgId: "org-a", userId: "self", scope: { year: 2027 } });
    expect(page.currentAssignment).toBeNull();
    expect(page.pendingInvites).toEqual([
      { id: "a2", shelter: { id: "s1", name: "Tent", shelterType: "tent", ownerName: "Owner" } },
    ]);
    expect(page.availableShelters[0].shelterLengthFt).toBe(10.5);
    expect(page.availableShelters[0].members[0]).not.toHaveProperty("email");
    const dialect = new PgDialect();
    expect(dialect.sqlToQuery(shelters.where.mock.calls[0][0]).params).toEqual(expect.arrayContaining(["org-a", 2027]));
    expect(dialect.sqlToQuery(assignments.where.mock.calls[0][0]).params).toContain("org-a");
    expect(dialect.sqlToQuery(assignments.innerJoin.mock.calls[0][1]).params).toContain("org-a");
    expect(dialect.sqlToQuery(owners.where.mock.calls[0][0]).params).toContain("org-a");
  });
  it("does not query assignments when this camp year has no shelters", async () => {
    select.mockReturnValue(query([]));
    expect(await getMemberShelterPage({ orgId: "org-a", userId: "self", scope: { year: 2028 } })).toEqual({
      currentAssignment: null,
      availableShelters: [],
      pendingInvites: [],
    });
    expect(select).toHaveBeenCalledOnce();
  });
});
