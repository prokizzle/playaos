import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock next/cache
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

// Track calls per table
const mockSelectResults: Record<string, { data: unknown; error: unknown }> = {};
const mockInsertResults: Record<string, { data: unknown; error: unknown }> = {};

function makeChain(table: string) {
  const chain: Record<string, ReturnType<typeof vi.fn>> = {};

  // All methods return chain for chaining, except terminal methods
  chain.select = vi.fn(() => chain);
  chain.insert = vi.fn(() => {
    const result = mockInsertResults[table] ?? { data: null, error: null };
    // Return a thenable that also has .select()
    return {
      select: vi.fn(() => ({
        single: vi.fn(() => Promise.resolve(result)),
      })),
      // biome-ignore lint/suspicious/noThenProperty: mock thenable for Supabase await
      then: (resolve: (v: unknown) => void) => resolve(result),
    };
  });
  chain.in = vi.fn(() => chain);
  chain.eq = vi.fn(() => chain);
  chain.ilike = vi.fn(() => chain);
  chain.order = vi.fn(() => chain);
  chain.limit = vi.fn(() => chain);
  chain.single = vi.fn(() => {
    const result = mockSelectResults[table] ?? { data: null, error: null };
    return Promise.resolve(result);
  });
  // Terminal: when awaited, return the select result
  // biome-ignore lint/suspicious/noThenProperty: mock thenable for Supabase await
  chain.then = (resolve: (v: unknown) => void) => {
    const result = mockSelectResults[table] ?? { data: null, error: null };
    return resolve(result);
  };

  return chain;
}

const tableChains: Record<string, ReturnType<typeof makeChain>> = {};

function getTableChain(table: string) {
  if (!tableChains[table]) {
    tableChains[table] = makeChain(table);
  }
  return tableChains[table];
}

const mockFrom = vi.fn((table: string) => getTableChain(table));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(() =>
    Promise.resolve({
      from: mockFrom,
      auth: { getUser: vi.fn(() => Promise.resolve({ data: { user: { id: "admin-1" } } })) },
    }),
  ),
  createServiceClient: vi.fn(() => ({
    from: mockFrom,
  })),
}));

vi.mock("@/lib/queries", () => ({
  listProfiles: vi.fn((_supabase: unknown, _filters: unknown, _fields: string) => {
    // Return a chainable mock that resolves to profiles select results
    const chain = getTableChain("profiles");
    return chain;
  }),
  getProfileById: vi.fn(() => Promise.resolve({ data: { id: "admin-1" } })),
  PROFILE_FIELDS: {
    forEmail: "id, name, first_name, last_name, email",
    summary: "id, name, email, role, status",
    full: "*",
  },
}));

vi.mock("@/lib/errors/handler", () => ({
  withErrorHandling: vi.fn(async (fn: () => Promise<unknown>) => {
    try {
      const data = await fn();
      return { success: true, data };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : "Unknown error" };
    }
  }),
}));

vi.mock("@/lib/errors/helpers", () => ({
  requireAuth: vi.fn(() => Promise.resolve({ id: "admin-1" })),
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
}));

vi.mock("@/lib/contracts", () => ({
  requires: vi.fn((condition: boolean, msg: string) => {
    if (!condition) throw new Error(msg);
  }),
}));

vi.mock("@/lib/cache", () => ({
  invalidate: { adminEmail: vi.fn() },
}));

vi.mock("@/lib/email/resend-broadcasts", () => ({
  createAudienceWithContacts: vi.fn(() => Promise.resolve({ audienceId: "aud-1" })),
  createAndSendBroadcast: vi.fn(() => Promise.resolve({})),
}));

vi.mock("@/lib/email/resend-contacts", () => ({
  setupResendContactSync: vi.fn(() => Promise.resolve({})),
  syncAllContacts: vi.fn(() => Promise.resolve({ synced: 10, failed: 0 })),
}));

vi.mock("@/lib/email/sync-templates", () => ({
  syncTemplatesToResend: vi.fn(() => Promise.resolve({ synced: 5, failed: 0 })),
}));

vi.mock("@/lib/email/preview-config", () => ({
  EMAIL_PREVIEW_TEMPLATES: [],
}));

vi.mock("@react-email/components", () => ({
  render: vi.fn(() => Promise.resolve("<html>mock</html>")),
}));

vi.mock("@/lib/email/templates/broadcast", () => ({
  BroadcastEmail: vi.fn(() => "mock-broadcast-email"),
}));

vi.mock("@/lib/storyblok/email-content", () => ({
  getEmailSendProps: vi.fn((_templateId: string, _vars: Record<string, string>, opts?: { defaultSubject?: string }) =>
    Promise.resolve({
      subject: opts?.defaultSubject ?? "Broadcast",
      baseContent: null,
      templateContent: null,
    }),
  ),
}));

import { getAvailableTags, getFilteredRecipients, searchMembers, sendBroadcast } from "./actions";

describe("getFilteredRecipients", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Clear all table chains so they are recreated
    for (const key of Object.keys(tableChains)) {
      delete tableChains[key];
    }
    for (const key of Object.keys(mockSelectResults)) {
      delete mockSelectResults[key];
    }
  });

  it("returns profiles filtered by status", async () => {
    const mockProfiles = [
      { id: "1", name: "Alice", email: "alice@test.com" },
      { id: "2", name: "Bob", email: "bob@test.com" },
    ];
    mockSelectResults.profiles = { data: mockProfiles, error: null };

    const result = await getFilteredRecipients({ status: ["active"] });

    expect(result).toEqual(mockProfiles);
  });

  it("returns empty array when no profiles match", async () => {
    mockSelectResults.profiles = { data: [], error: null };

    const result = await getFilteredRecipients({ status: ["active"] });

    expect(result).toEqual([]);
  });

  it("throws when supabase query fails", async () => {
    mockSelectResults.profiles = { data: null, error: { message: "DB error" } };

    await expect(getFilteredRecipients({ status: ["active"] })).rejects.toEqual({ message: "DB error" });
  });

  it("fetches specific members when memberIds provided", async () => {
    const mockMembers = [{ id: "m1", name: "Member One", email: "m1@test.com" }];
    mockSelectResults.profiles = { data: mockMembers, error: null };

    const result = await getFilteredRecipients({ memberIds: ["m1"] });

    expect(result).toEqual(mockMembers);
    // Should query profiles directly, not use listProfiles
    expect(mockFrom).toHaveBeenCalledWith("profiles");
  });

  it("filters by tag IDs via member_tag_assignments", async () => {
    // Tag assignments return user IDs
    mockSelectResults.member_tag_assignments = {
      data: [{ user_id: "u1" }, { user_id: "u2" }],
      error: null,
    };
    // Profile query returns matching profiles
    mockSelectResults.profiles = {
      data: [
        { id: "u1", name: "User 1", email: "u1@test.com" },
        { id: "u2", name: "User 2", email: "u2@test.com" },
      ],
      error: null,
    };

    const result = await getFilteredRecipients({ tagIds: ["tag-1"] });

    expect(result).toHaveLength(2);
    expect(mockFrom).toHaveBeenCalledWith("member_tag_assignments");
  });

  it("returns empty when tag has no assignments", async () => {
    mockSelectResults.member_tag_assignments = { data: [], error: null };

    const result = await getFilteredRecipients({ tagIds: ["tag-empty"] });

    expect(result).toEqual([]);
  });

  it("deduplicates tag user IDs when member has multiple matching tags", async () => {
    mockSelectResults.member_tag_assignments = {
      data: [{ user_id: "u1" }, { user_id: "u1" }, { user_id: "u2" }],
      error: null,
    };
    mockSelectResults.profiles = {
      data: [
        { id: "u1", name: "User 1", email: "u1@test.com" },
        { id: "u2", name: "User 2", email: "u2@test.com" },
      ],
      error: null,
    };

    const result = await getFilteredRecipients({ tagIds: ["tag-1", "tag-2"] });

    expect(result).toHaveLength(2);
  });

  it("filters by role", async () => {
    mockSelectResults.profiles = {
      data: [{ id: "a1", name: "Admin", email: "admin@test.com" }],
      error: null,
    };

    const result = await getFilteredRecipients({ roles: ["admin"] });

    expect(result).toHaveLength(1);
    const profileChain = getTableChain("profiles");
    expect(profileChain.in).toHaveBeenCalledWith("role", ["admin"]);
  });
});

describe("getAvailableTags", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const key of Object.keys(tableChains)) {
      delete tableChains[key];
    }
    for (const key of Object.keys(mockSelectResults)) {
      delete mockSelectResults[key];
    }
  });

  it("returns tags with member counts", async () => {
    mockSelectResults.member_tags = {
      data: [
        { id: "t1", name: "Council", color: "primary", member_tag_assignments: [{ count: 5 }] },
        { id: "t2", name: "Build Crew", color: "warning", member_tag_assignments: [{ count: 12 }] },
      ],
      error: null,
    };

    const result = await getAvailableTags();

    expect(result).toEqual([
      { id: "t1", name: "Council", color: "primary", memberCount: 5 },
      { id: "t2", name: "Build Crew", color: "warning", memberCount: 12 },
    ]);
  });

  it("returns empty array when no tags exist", async () => {
    mockSelectResults.member_tags = { data: [], error: null };

    const result = await getAvailableTags();

    expect(result).toEqual([]);
  });

  it("handles missing count gracefully", async () => {
    mockSelectResults.member_tags = {
      data: [{ id: "t1", name: "New Tag", color: "neutral", member_tag_assignments: [] }],
      error: null,
    };

    const result = await getAvailableTags();

    expect(result).toEqual([{ id: "t1", name: "New Tag", color: "neutral", memberCount: 0 }]);
  });

  it("throws when query fails", async () => {
    mockSelectResults.member_tags = { data: null, error: { message: "DB error" } };

    await expect(getAvailableTags()).rejects.toEqual({ message: "DB error" });
  });
});

describe("searchMembers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const key of Object.keys(tableChains)) {
      delete tableChains[key];
    }
    for (const key of Object.keys(mockSelectResults)) {
      delete mockSelectResults[key];
    }
  });

  it("returns matching members", async () => {
    mockSelectResults.profiles = {
      data: [
        { id: "1", name: "Alice Smith", email: "alice@test.com" },
        { id: "2", name: "Alice Jones", email: "alice2@test.com" },
      ],
      error: null,
    };

    const result = await searchMembers("Alice");

    expect(result).toHaveLength(2);
    expect(mockFrom).toHaveBeenCalledWith("profiles");
  });

  it("returns empty array on empty search with no results", async () => {
    mockSelectResults.profiles = { data: [], error: null };

    const result = await searchMembers("");

    expect(result).toEqual([]);
  });

  it("throws when query fails", async () => {
    mockSelectResults.profiles = { data: null, error: { message: "DB error" } };

    await expect(searchMembers("test")).rejects.toEqual({ message: "DB error" });
  });

  it("applies ilike filter for non-empty queries", async () => {
    mockSelectResults.profiles = { data: [], error: null };

    await searchMembers("Bob");

    const profileChain = getTableChain("profiles");
    expect(profileChain.ilike).toHaveBeenCalledWith("name", "%Bob%");
  });

  it("limits results to 20", async () => {
    mockSelectResults.profiles = { data: [], error: null };

    await searchMembers("test");

    const profileChain = getTableChain("profiles");
    expect(profileChain.limit).toHaveBeenCalledWith(20);
  });
});

describe("sendBroadcast", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const key of Object.keys(tableChains)) {
      delete tableChains[key];
    }
    for (const key of Object.keys(mockSelectResults)) {
      delete mockSelectResults[key];
    }
    for (const key of Object.keys(mockInsertResults)) {
      delete mockInsertResults[key];
    }
  });

  it("returns error when no recipients match", async () => {
    mockSelectResults.profiles = { data: [], error: null };

    const formData = new FormData();
    formData.set("subject", "Test");
    formData.set("body", "Hello");
    formData.set("filter", JSON.stringify({ status: ["active"] }));

    const result = await sendBroadcast(formData);

    expect(result).toEqual({ error: "No recipients match the filter criteria" });
  });
});
