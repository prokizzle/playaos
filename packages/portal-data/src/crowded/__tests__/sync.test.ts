import { beforeEach, describe, expect, it, vi } from "vitest";

const mockSelectWhere = vi.hoisted(() => vi.fn());
const mockUpdateWhere = vi.hoisted(() => vi.fn());
const mockBulkCreateContacts = vi.hoisted(() => vi.fn());

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => ({ from: () => ({ where: mockSelectWhere }) }),
    update: () => ({ set: () => ({ where: mockUpdateWhere }) }),
  },
}));

vi.mock("../client", () => ({
  getCrowdedClient: () => ({ bulkCreateContacts: mockBulkCreateContacts }),
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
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

  it("returns early when there are no profiles to sync", async () => {
    mockSelectWhere.mockResolvedValue([]);
    await syncMembersToContacts({ orgId: "org-1", chapterId: "chapter-1" });
    expect(mockBulkCreateContacts).not.toHaveBeenCalled();
  });

  it("omits profile id filter when profileIds is not passed", async () => {
    const profile = {
      id: "p-1",
      firstName: "Jane",
      lastName: "Doe",
      email: "jane@camp.com",
      phone: "5555550100",
      birthday: "1990-01-01",
      crowdedContactId: null,
      orgId: "org-1",
    };
    mockSelectWhere.mockResolvedValue([profile]);
    mockBulkCreateContacts.mockResolvedValue({
      contacts: [{ id: "c-1", idempotencyKey: profile.id }],
    });

    await syncMembersToContacts({ orgId: "org-1", chapterId: "chapter-1" });

    expect(mockSelectWhere).toHaveBeenCalled();
    expect(mockBulkCreateContacts).toHaveBeenCalledOnce();
  });

  it("formats E.164 for 11-digit US numbers and strips non-digits for international", async () => {
    const p10 = {
      id: "p-10",
      firstName: "A",
      lastName: "B",
      email: "a@b.co",
      phone: "(555) 555-0100",
      birthday: "",
      crowdedContactId: null,
      orgId: "org-1",
    };
    const p11 = {
      id: "p-11",
      firstName: "C",
      lastName: "D",
      email: "c@d.co",
      phone: "1-555-555-0101",
      birthday: "",
      crowdedContactId: null,
      orgId: "org-1",
    };
    const pIntl = {
      id: "p-intl",
      firstName: "E",
      lastName: "F",
      email: "e@f.co",
      phone: "+44 20 7946 0958",
      birthday: "",
      crowdedContactId: null,
      orgId: "org-1",
    };
    mockSelectWhere.mockResolvedValue([p10, p11, pIntl]);
    mockBulkCreateContacts.mockResolvedValue({
      contacts: [
        { id: "c1", idempotencyKey: p10.id },
        { id: "c2", idempotencyKey: p11.id },
        { id: "c3", idempotencyKey: pIntl.id },
      ],
    });

    await syncMembersToContacts({ orgId: "org-1", chapterId: "ch", profileIds: [p10.id, p11.id, pIntl.id] });

    expect(mockBulkCreateContacts).toHaveBeenCalledWith(
      "ch",
      expect.objectContaining({
        contacts: expect.arrayContaining([
          expect.objectContaining({ mobile: "+15555550100" }),
          expect.objectContaining({ mobile: "+15555550101" }),
          expect.objectContaining({ mobile: "+442079460958" }),
        ]),
      }),
    );
  });

  it("skips profile update when Crowded omits idempotencyKey on a created contact", async () => {
    const profile = {
      id: "p-1",
      firstName: "Jane",
      lastName: "Doe",
      email: "jane@camp.com",
      phone: "",
      birthday: "",
      crowdedContactId: null,
      orgId: "org-1",
    };
    mockSelectWhere.mockResolvedValue([profile]);
    mockBulkCreateContacts.mockResolvedValue({
      contacts: [{ id: "c-orphan" }],
    });

    await syncMembersToContacts({ orgId: "org-1", chapterId: "chapter-1", profileIds: ["p-1"] });

    expect(mockUpdateWhere).not.toHaveBeenCalled();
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
