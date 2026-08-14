import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRequireAdminContext,
  mockGetValidGoogleAccessToken,
  mockGetActiveYear,
  mockGetOrgName,
  mockFindOrCreateContactGroup,
  mockSearchContactByEmail,
  mockCreateContact,
  mockAddContactsToGroup,
  mockSelect,
} = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockGetValidGoogleAccessToken: vi.fn(),
  mockGetActiveYear: vi.fn(),
  mockGetOrgName: vi.fn(),
  mockFindOrCreateContactGroup: vi.fn(),
  mockSearchContactByEmail: vi.fn(),
  mockCreateContact: vi.fn(),
  mockAddContactsToGroup: vi.fn(),
  mockSelect: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mockRequireAdminContext,
}));

vi.mock("@playa-os/portal-data/google/tokens", () => ({
  getValidGoogleAccessToken: mockGetValidGoogleAccessToken,
}));

vi.mock("@playa-os/portal-data/queries/active-year", () => ({
  getActiveYear: mockGetActiveYear,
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
  memberCampYears: { userId: "memberCampYears.userId", year: "memberCampYears.year", orgId: "memberCampYears.orgId" },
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

import { syncMembersToGoogleContacts } from "./actions";

describe("syncMembersToGoogleContacts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "admin-1" });
    mockGetValidGoogleAccessToken.mockResolvedValue("token");
    mockGetActiveYear.mockResolvedValue({ year: 2026 });
    mockGetOrgName.mockResolvedValue("Dusty Camp");
    mockFindOrCreateContactGroup.mockResolvedValue("groups/123");
    mockSearchContactByEmail.mockResolvedValue(null);
    mockCreateContact.mockResolvedValue({ resourceName: "people/1" });
    mockAddContactsToGroup.mockResolvedValue(undefined);

    mockSelect.mockReturnValueOnce(makeSelectChain([{ userId: "member-1" }])).mockReturnValueOnce(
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
    const result = await syncMembersToGoogleContacts();

    expect(mockGetOrgName).toHaveBeenCalledWith("org-1");
    expect(mockFindOrCreateContactGroup).toHaveBeenCalledWith("token", "Dusty Camp 2026");
    expect(result).toEqual({
      success: true,
      data: expect.objectContaining({ groupName: "Dusty Camp 2026", created: 1, total: 1 }),
    });
  });
});
