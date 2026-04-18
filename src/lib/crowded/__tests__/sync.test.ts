import { beforeEach, describe, expect, it, vi } from "vitest";

const mockSelectWhere = vi.hoisted(() => vi.fn());
const mockUpdateWhere = vi.hoisted(() => vi.fn());
const mockBulkCreateContacts = vi.hoisted(() => vi.fn());

vi.mock("@/lib/drizzle", () => ({
  db: {
    select: () => ({ from: () => ({ where: mockSelectWhere }) }),
    update: () => ({ set: () => ({ where: mockUpdateWhere }) }),
  },
}));

vi.mock("../client", () => ({
  getCrowdedClient: () => ({ bulkCreateContacts: mockBulkCreateContacts }),
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logInfo: vi.fn(),
  logWarning: vi.fn(),
}));

import { syncMembersToContacts } from "../sync";

describe("syncMembersToContacts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateWhere.mockResolvedValue(undefined);
  });

  it("batches up to 100 contacts per API call", async () => {
    const ps = Array.from({ length: 150 }, (_, i) => ({
      id: `profile-${i}`,
      firstName: "Jane",
      lastName: `Doe ${i}`,
      email: `jane${i}@camp.com`,
      phone: "+15555550100",
      birthday: "1990-01-01",
      crowdedContactId: null,
      orgId: "org-1",
    }));
    mockSelectWhere.mockResolvedValue(ps);
    mockBulkCreateContacts.mockResolvedValue({
      contacts: ps.slice(0, 100).map((p, i) => ({ id: `c-${i}`, idempotencyKey: p.id })),
    });

    await syncMembersToContacts({ orgId: "org-1", chapterId: "chapter-1", profileIds: ps.map((p) => p.id) });

    expect(mockBulkCreateContacts).toHaveBeenCalledTimes(2);
  });

  it("flags profiles as crowded_sync_pending on API failure", async () => {
    const profile = {
      id: "p-1",
      firstName: "Jane",
      lastName: "Doe",
      email: "jane@camp.com",
      phone: "+1555",
      birthday: "1990-01-01",
      crowdedContactId: null,
      orgId: "org-1",
    };
    mockSelectWhere.mockResolvedValue([profile]);
    mockBulkCreateContacts.mockRejectedValue(new Error("Network error"));

    await syncMembersToContacts({ orgId: "org-1", chapterId: "chapter-1", profileIds: ["p-1"] });

    expect(mockUpdateWhere).toHaveBeenCalled();
  });
});
