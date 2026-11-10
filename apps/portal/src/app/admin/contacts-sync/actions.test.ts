import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockReadScope,
  mockListScopeAttendees,
  mockGetValidGoogleAccessToken,
  mockGetOrgName,
  mockFindOrCreateContactGroup,
  mockSearchContactByEmail,
  mockCreateContact,
  mockAddContactsToGroup,
  mockSelect,
} = vi.hoisted(() => ({
  mockReadScope: vi.fn(),
  mockListScopeAttendees: vi.fn(),
  mockGetValidGoogleAccessToken: vi.fn(),
  mockGetOrgName: vi.fn(),
  mockFindOrCreateContactGroup: vi.fn(),
  mockSearchContactByEmail: vi.fn(),
  mockCreateContact: vi.fn(),
  mockAddContactsToGroup: vi.fn(),
  mockSelect: vi.fn(),
}));

// Gate + token re-authorization and the attendee read have their own tests.
vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: vi.fn().mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" }),
}));
// mockReadScope stands in for the token re-authorization; it resolves `{ orgId, profileId, scope }`.
vi.mock("@/lib/admin-rendered-scope", () => ({
  resolveAdminReadScope: async (_caller: unknown, token: unknown) => (await mockReadScope(token)).scope,
}));
vi.mock("@/lib/scope-attendees", () => ({ listScopeAttendees: mockListScopeAttendees }));

vi.mock("@playa-os/portal-data/google/tokens", () => ({
  getValidGoogleAccessToken: mockGetValidGoogleAccessToken,
}));

vi.mock("@playa-os/portal-data/config/org-branding", () => ({
  getOrgName: mockGetOrgName,
}));

vi.mock("@playa-os/portal-data/google/contacts", () => ({
  findOrCreateContactGroup: mockFindOrCreateContactGroup,
  searchContactByEmail: mockSearchContactByEmail,
  createContact: mockCreateContact,
  addContactsToGroup: mockAddContactsToGroup,
}));

vi.mock("@playa-os/portal-infra/errors/handler", () => ({
  withErrorHandling: vi.fn(async (fn: () => Promise<unknown>) => {
    const data = await fn();
    return { success: true, data };
  }),
}));

vi.mock("@playa-os/db/schema", () => ({
  profiles: {
    firstName: "profiles.firstName",
    lastName: "profiles.lastName",
    name: "profiles.name",
    email: "profiles.email",
    phone: "profiles.phone",
    playaName: "profiles.playaName",
    id: "profiles.id",
    orgId: "profiles.orgId",
  },
}));

function makeSelectChain(result: unknown[]) {
  const chain = {
    from: vi.fn().mockReturnThis(),
    where: vi.fn().mockResolvedValue(result),
  };
  return chain;
}

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: (...args: unknown[]) => mockSelect(...args),
  },
}));

import { getContactsSyncPreview, syncMembersToGoogleContacts } from "./actions";

const ANNUAL = { kind: "annual", year: 2026 } as const;
const EVENT_A = { kind: "event", event: { id: "event-a", name: "Burn 2026", slug: "burn-2026" }, year: 2026 } as const;

describe("syncMembersToGoogleContacts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockReadScope.mockResolvedValue({ orgId: "org-1", profileId: "admin-1", scope: ANNUAL });
    mockListScopeAttendees.mockResolvedValue([{ profileId: "member-1" }]);
    mockGetValidGoogleAccessToken.mockResolvedValue("token");
    mockGetOrgName.mockResolvedValue("Dusty Camp");
    mockFindOrCreateContactGroup.mockResolvedValue("groups/123");
    mockSearchContactByEmail.mockResolvedValue(null);
    mockCreateContact.mockResolvedValue({ resourceName: "people/1" });
    mockAddContactsToGroup.mockResolvedValue(undefined);

    mockSelect.mockReturnValueOnce(
      makeSelectChain([
        {
          firstName: "Ada",
          lastName: "Lovelace",
          name: "Ada Lovelace",
          email: "ada@example.com",
          phone: null,
          playaName: null,
        },
      ]),
    );
  });

  it("builds the Google Contacts group name from getOrgName(orgId), not env branding", async () => {
    const result = await syncMembersToGoogleContacts("annual:2026");

    expect(mockReadScope).toHaveBeenCalledWith("annual:2026");
    expect(mockListScopeAttendees).toHaveBeenCalledWith("org-1", ANNUAL);
    expect(mockGetOrgName).toHaveBeenCalledWith("org-1");
    expect(mockFindOrCreateContactGroup).toHaveBeenCalledWith("token", "Dusty Camp 2026");
    expect(result).toEqual({
      success: true,
      data: expect.objectContaining({ groupName: "Dusty Camp 2026", created: 1, total: 1 }),
    });
  });

  it("syncs only event A's attendees into A's own group (ADR-132)", async () => {
    mockReadScope.mockResolvedValue({ orgId: "org-1", profileId: "admin-1", scope: EVENT_A });

    const result = await syncMembersToGoogleContacts("event-a");

    expect(mockReadScope).toHaveBeenCalledWith("event-a");
    expect(mockListScopeAttendees).toHaveBeenCalledWith("org-1", EVENT_A);
    expect(mockFindOrCreateContactGroup).toHaveBeenCalledWith("token", "Dusty Camp Burn 2026 (burn-2026)");
    expect(result).toEqual({ success: true, data: expect.objectContaining({ created: 1, total: 1 }) });
  });

  it("previews the same scope's attendees the sync would push", async () => {
    mockReadScope.mockResolvedValue({ orgId: "org-1", profileId: "admin-1", scope: EVENT_A });
    mockSelect.mockReset().mockReturnValueOnce({
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue([]),
    });

    const result = await getContactsSyncPreview("event-a");

    expect(mockListScopeAttendees).toHaveBeenCalledWith("org-1", EVENT_A);
    expect(result).toEqual({ success: true, data: { preview: [], totalCount: 1 } });
  });
});
