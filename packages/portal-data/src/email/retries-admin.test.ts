import { beforeEach, describe, expect, it, vi } from "vitest";

const mockRows = vi.fn();
const mockCounts = vi.fn();

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => ({
      from: () => ({
        where: () => ({
          orderBy: () => ({ limit: () => ({ offset: mockRows }) }),
          groupBy: (...args: unknown[]) => mockCounts(...args),
        }),
      }),
    }),
  },
}));

import { countEmailRetriesByStatus, EMAIL_RETRY_STATUSES, listEmailRetries } from "./retries-admin";

beforeEach(() => {
  vi.clearAllMocks();
  mockRows.mockResolvedValue([{ id: "r1", status: "pending" }]);
  mockCounts.mockResolvedValue([{ status: "pending", total: 3 }]);
});

describe("listEmailRetries", () => {
  it("returns rows", async () => {
    const rows = await listEmailRetries({ orgId: "org-1" });
    expect(rows).toEqual([{ id: "r1", status: "pending" }]);
  });
});

describe("countEmailRetriesByStatus", () => {
  it("maps counts to numbers", async () => {
    const counts = await countEmailRetriesByStatus({ orgId: "org-1" });
    expect(counts).toEqual([{ status: "pending", total: 3 }]);
  });
});

describe("EMAIL_RETRY_STATUSES", () => {
  it("lists every retry status", () => {
    expect(EMAIL_RETRY_STATUSES).toContain("pending");
    expect(EMAIL_RETRY_STATUSES).toContain("dead");
  });
});
