import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockFindMany } = vi.hoisted(() => ({ mockFindMany: vi.fn() }));

vi.mock("@playa-os/db/client", () => ({ dbAdmin: { query: { events: { findMany: mockFindMany } } } }));
vi.mock("@playa-os/db/schema", () => ({
  events: { orgId: "events.orgId", status: "events.status", startDate: "events.startDate", name: "events.name" },
}));
vi.mock("drizzle-orm", () => ({
  and: (...a: unknown[]) => ({ op: "and", a }),
  eq: (...a: unknown[]) => ({ op: "eq", a }),
  asc: (a: unknown) => ({ op: "asc", a }),
  sql: (...a: unknown[]) => ({ op: "sql", a }),
}));

import { listOrgEvents } from "./events";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const row = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Burning Man 2027",
  status: "published",
  startDate: "2027-08-29",
  endDate: "2027-09-06",
  timezone: "America/Los_Angeles",
};

beforeEach(() => {
  mockFindMany.mockReset();
  mockFindMany.mockResolvedValue([row]);
});

describe("listOrgEvents", () => {
  it("lists the camp's published events by default, with only the public fields", async () => {
    await expect(listOrgEvents(ORG_ID)).resolves.toEqual([row]);

    const query = mockFindMany.mock.calls[0][0];
    expect(JSON.stringify(query.where)).toBe(
      JSON.stringify({
        op: "and",
        a: [
          { op: "eq", a: ["events.orgId", ORG_ID] },
          { op: "eq", a: ["events.status", "published"] },
        ],
      }),
    );
    expect(query.columns).toEqual({
      id: true,
      name: true,
      status: true,
      startDate: true,
      endDate: true,
      timezone: true,
    });
  });

  it("filters by the requested status, still scoped to the camp", async () => {
    await listOrgEvents(ORG_ID, { status: "draft" });

    const where = JSON.stringify(mockFindMany.mock.calls[0][0].where);
    expect(where).toContain(ORG_ID);
    expect(where).toContain('"draft"');
  });

  it("throws on a status outside EVENT_STATUSES instead of passing it through", async () => {
    mockFindMany.mockResolvedValue([{ ...row, status: "cancelled" }]);

    await expect(listOrgEvents(ORG_ID)).rejects.toThrow(`Event ${row.id} has unknown status "cancelled"`);
  });
});
