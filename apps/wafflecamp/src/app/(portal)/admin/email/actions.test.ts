vi.mock("@/lib/playaos/request", () => ({
  requirePlayaosAdmin: async () => {
    const { buildCommunicationsDomain } = await import("@/lib/playaos/domains/communications");
    return {
      communications: buildCommunicationsDomain(() => {
        throw new Error("legacy");
      }, "legacy"),
    };
  },
}));

import { assert, beforeEach, describe, expect, it, type Mock, vi } from "vitest";

// Mock next/cache
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

// Track calls per table
interface MockQueryResult {
  data?: unknown;
  error: unknown;
  count?: number | null;
}

const mockSelectResults: Record<string, MockQueryResult> = {};
// Overrides for .single() calls specifically (e.g. role-check queries)
const mockSingleResults: Record<string, { data: unknown; error: unknown }> = {};
const mockInsertResults: Record<string, { data: unknown; error: unknown }> = {};

interface MockChain {
  select: Mock;
  insert: Mock;
  update: Mock;
  in: Mock;
  eq: Mock;
  ilike: Mock;
  is: Mock;
  order: Mock;
  limit: Mock;
  single: Mock;
  then: (resolve: (v: unknown) => void) => void;
}

function makeChain(table: string) {
  // All methods return chain for chaining, except terminal methods
  const chain: MockChain = {
    select: vi.fn(() => chain),
    insert: vi.fn(() => {
      const result = mockInsertResults[table] ?? { data: null, error: null };
      // Return a thenable that also has .select()
      return {
        select: vi.fn(() => ({
          single: vi.fn(() => Promise.resolve(result)),
        })),
        // biome-ignore lint/suspicious/noThenProperty: mock thenable for Supabase await
        then: (resolve: (v: unknown) => void) => resolve(result),
      };
    }),
    update: vi.fn(() => chain),
    in: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    ilike: vi.fn(() => chain),
    is: vi.fn(() => chain),
    order: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    single: vi.fn(() => {
      const result = mockSingleResults[table] ?? mockSelectResults[table] ?? { data: null, error: null };
      return Promise.resolve(result);
    }),
    // Terminal: when awaited, return the select result
    // biome-ignore lint/suspicious/noThenProperty: mock thenable for Supabase await
    then: (resolve: (v: unknown) => void) => {
      const result = mockSelectResults[table] ?? { data: null, error: null };
      return resolve(result);
    },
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
  getProfileById: vi.fn(() => Promise.resolve({ data: { id: "admin-1", role: "admin" }, error: null })),
  hasProfileRole: vi.fn(() => Promise.resolve(true)),
  requireProfileRole: vi.fn(() => Promise.resolve({ id: "admin-1", role: "admin" })),
  ADMIN_LEVEL_ROLES: ["admin", "super_admin"],
  PROFILE_FIELDS: {
    forEmail: "id, name, first_name, last_name, email",
    forAuth: "id, role, status",
    forRole: "id, role",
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
  logWarning: vi.fn(),
}));

vi.mock("@/lib/contracts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/contracts")>();
  return {
    ...actual,
    requires: vi.fn((condition: boolean, msg: string) => {
      if (!condition) throw new Error(msg);
    }),
  };
});

vi.mock("@/lib/cache", () => ({
  invalidate: { adminEmail: vi.fn() },
}));

vi.mock("@/lib/email/resend-broadcasts", () => ({
  ensureContactsInAudience: vi.fn(() => Promise.resolve({ audienceId: "aud-1" })),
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
  fetchEmailBaseContent: vi.fn(() =>
    Promise.resolve({
      logoImage: "",
      logoText: "Test Camp",
      footerText: "Test Footer",
      footerUrl: "https://test.com",
      footerUrlText: "test.com",
      noreplyText: "Do not reply",
      contactEmail: "test@test.com",
    }),
  ),
  fetchEmailTemplateDraft: vi.fn(() => Promise.resolve(null)),
}));

import { createAndSendBroadcast } from "@/lib/email/resend-broadcasts";
import { createClient } from "@/lib/supabase/server";

import {
  getAvailableTags,
  getEmailCmsPreview,
  getEmailPreviewHtml,
  getFilteredRecipients,
  getSegmentCounts,
  searchMembers,
  sendBroadcast,
  sendSegmentBroadcast,
  setupContactSync,
  syncEmailTemplates,
  triggerContactSync,
} from "./actions";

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
    for (const key of Object.keys(mockSingleResults)) {
      delete mockSingleResults[key];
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

  it("throws when member ID recipient lookup fails", async () => {
    mockSelectResults.profiles = { data: null, error: { message: "Member lookup failed" } };

    await expect(getFilteredRecipients({ memberIds: ["member-1"] })).rejects.toEqual({
      message: "Member lookup failed",
    });
  });

  it("returns empty recipients when member ID lookup returns null data", async () => {
    mockSelectResults.profiles = { data: null, error: null };

    const result = await getFilteredRecipients({ memberIds: ["member-1"] });

    expect(result).toEqual([]);
  });

  it("throws when tag assignment lookup fails", async () => {
    mockSelectResults.member_tag_assignments = { data: null, error: { message: "Tag lookup failed" } };

    await expect(getFilteredRecipients({ tagIds: ["tag-1"] })).rejects.toEqual({ message: "Tag lookup failed" });
  });

  it("returns empty recipients when tag assignment lookup returns null data", async () => {
    mockSelectResults.member_tag_assignments = { data: null, error: null };

    const result = await getFilteredRecipients({ tagIds: ["tag-1"] });

    expect(result).toEqual([]);
  });

  it("filters by attending camp year IDs", async () => {
    mockSelectResults.member_camp_years = {
      data: [{ user_id: "u1" }, { user_id: "u2" }],
      error: null,
    };
    mockSelectResults.profiles = {
      data: [
        { id: "u1", name: "User 1", email: "u1@test.com" },
        { id: "u2", name: "User 2", email: "u2@test.com" },
      ],
      error: null,
    };

    const result = await getFilteredRecipients({ isAttending: true });

    expect(result).toHaveLength(2);
    expect(getTableChain("member_camp_years").eq).toHaveBeenCalledWith("attendance_response", "attending");
    expect(getTableChain("profiles").in).toHaveBeenCalledWith("id", ["u1", "u2"]);
  });

  it("returns empty recipients when attending camp year filter has no matches", async () => {
    mockSelectResults.member_camp_years = { data: [], error: null };

    const result = await getFilteredRecipients({ isAttending: true });

    expect(result).toEqual([]);
  });

  it("excludes attending camp year IDs for not-attending filters", async () => {
    mockSelectResults.member_camp_years = { data: [{ user_id: "u1" }], error: null };
    mockSelectResults.profiles = {
      data: [
        { id: "u1", name: "User 1", email: "u1@test.com" },
        { id: "u2", name: "User 2", email: "u2@test.com" },
      ],
      error: null,
    };

    const result = await getFilteredRecipients({ isAttending: false });

    expect(result).toEqual([{ id: "u2", name: "User 2", email: "u2@test.com" }]);
  });

  it("filters by build week camp year IDs", async () => {
    mockSelectResults.member_camp_years = { data: [{ user_id: "u2" }], error: null };
    mockSelectResults.profiles = {
      data: [{ id: "u2", name: "Build User", email: "build@test.com" }],
      error: null,
    };

    const result = await getFilteredRecipients({ isBuildWeek: true });

    expect(result).toEqual([{ id: "u2", name: "Build User", email: "build@test.com" }]);
    expect(getTableChain("member_camp_years").eq).toHaveBeenCalledWith("is_build_week", true);
  });

  it("throws when camp year recipient lookup fails", async () => {
    mockSelectResults.member_camp_years = { data: null, error: { message: "Camp year lookup failed" } };

    await expect(getFilteredRecipients({ isBuildWeek: true })).rejects.toEqual({
      message: "Camp year lookup failed",
    });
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
    for (const key of Object.keys(mockSingleResults)) {
      delete mockSingleResults[key];
    }
    for (const key of Object.keys(mockInsertResults)) {
      delete mockInsertResults[key];
    }
  });

  it("returns error when no recipients match", async () => {
    // .single() for admin role check returns admin profile
    mockSingleResults.profiles = { data: { id: "admin-1", role: "admin" }, error: null };
    // list query (via listProfiles thenable) returns empty array
    mockSelectResults.profiles = { data: [], error: null };

    const formData = new FormData();
    formData.set("subject", "Test");
    formData.set("body", "Hello");
    formData.set("filter", JSON.stringify({ status: ["active"] }));

    const result = await sendBroadcast(formData);

    expect(result).toEqual({ error: "No recipients match the filter criteria" });
  });

  it("returns error when filter JSON is invalid", async () => {
    mockSingleResults.profiles = { data: { id: "admin-1", role: "admin" }, error: null };

    const formData = new FormData();
    formData.set("subject", "Test");
    formData.set("body", "Hello");
    formData.set("filter", "{not-json");

    const result = await sendBroadcast(formData);
    expect(result).toEqual({ error: "Invalid filter JSON" });
  });

  it("returns error when filter criteria schema is invalid", async () => {
    mockSingleResults.profiles = { data: { id: "admin-1", role: "admin" }, error: null };
    const formData = new FormData();
    formData.set("subject", "Test");
    formData.set("body", "Hello");
    formData.set("filter", JSON.stringify({ status: "active" })); // should be array

    const result = await sendBroadcast(formData);
    expect(result.error).toBeTruthy();
  });

  it("returns success when broadcast is created and sent", async () => {
    mockSingleResults.profiles = { data: { id: "admin-1", role: "admin" }, error: null };
    mockSelectResults.profiles = {
      data: [{ id: "u1", name: "Alex Doe", first_name: "Alex", email: "alex@test.com" }],
      error: null,
    };
    mockInsertResults.email_broadcasts = { data: { id: "broadcast-1" }, error: null };
    mockSelectResults.email_broadcast_recipients = { data: null, error: null };

    const formData = new FormData();
    formData.set("subject", "Camp Update");
    formData.set("body", "Hello everyone");
    formData.set("filter", JSON.stringify({ status: ["active"] }));

    const result = await sendBroadcast(formData);

    expect(result).toEqual({ success: true, sent: 1, failed: 0, total: 1 });
  });

  it("returns resend failure error when broadcast send throws", async () => {
    mockSingleResults.profiles = { data: { id: "admin-1", role: "admin" }, error: null };
    mockSelectResults.profiles = {
      data: [{ id: "u1", name: "Alex Doe", first_name: "Alex", email: "alex@test.com" }],
      error: null,
    };
    mockInsertResults.email_broadcasts = { data: { id: "broadcast-2" }, error: null };
    vi.mocked(createAndSendBroadcast).mockRejectedValueOnce(new Error("Resend failed"));

    const formData = new FormData();
    formData.set("subject", "Camp Update");
    formData.set("body", "Hello everyone");
    formData.set("filter", JSON.stringify({ status: ["active"] }));

    const result = await sendBroadcast(formData);
    expect(result).toEqual({ error: "Resend failed" });
  });

  it("creates broadcast from default filters and stores HTML bodies separately", async () => {
    mockSingleResults.profiles = { data: { id: "admin-1", role: "admin" }, error: null };
    mockSelectResults.profiles = {
      data: [{ id: "u1", name: "Alex Doe", first_name: "Alex", email: "alex@test.com" }],
      error: null,
    };
    mockInsertResults.email_broadcasts = { data: { id: "broadcast-html" }, error: null };
    mockSelectResults.email_broadcasts = { data: null, error: null };

    const formData = new FormData();
    formData.set("subject", "HTML Update");
    formData.set("body", "<p>Hello everyone</p>");

    const result = await sendBroadcast(formData);

    expect(result).toEqual({ success: true, sent: 1, failed: 0, total: 1 });
    expect(getTableChain("email_broadcasts").insert).toHaveBeenCalledWith(
      expect.objectContaining({
        body: "",
        body_html: "<p>Hello everyone</p>",
        filters: {},
      }),
    );
  });

  it("returns broadcast insert errors", async () => {
    mockSingleResults.profiles = { data: { id: "admin-1", role: "admin" }, error: null };
    mockSelectResults.profiles = {
      data: [{ id: "u1", name: "Alex Doe", email: "alex@test.com" }],
      error: null,
    };
    mockInsertResults.email_broadcasts = { data: null, error: { message: "Broadcast insert failed" } };

    const formData = new FormData();
    formData.set("subject", "Camp Update");
    formData.set("body", "Hello everyone");

    const result = await sendBroadcast(formData);

    expect(result).toEqual({ error: "Broadcast insert failed" });
  });

  it("continues when recipient tracking insert fails", async () => {
    mockSingleResults.profiles = { data: { id: "admin-1", role: "admin" }, error: null };
    mockSelectResults.profiles = {
      data: [{ id: "u1", name: "Alex Doe", email: "alex@test.com" }],
      error: null,
    };
    mockInsertResults.email_broadcasts = { data: { id: "broadcast-recipient-error" }, error: null };
    mockInsertResults.email_broadcast_recipients = { data: null, error: { message: "Recipient insert failed" } };

    const formData = new FormData();
    formData.set("subject", "Camp Update");
    formData.set("body", "Hello everyone");

    const result = await sendBroadcast(formData);

    expect(result).toEqual({ success: true, sent: 1, failed: 0, total: 1 });
  });

  it("continues when marking broadcast sent fails", async () => {
    mockSingleResults.profiles = { data: { id: "admin-1", role: "admin" }, error: null };
    mockSelectResults.profiles = {
      data: [{ id: "u1", name: "Single", first_name: null, email: "single@test.com" }],
      error: null,
    };
    mockInsertResults.email_broadcasts = { data: { id: "broadcast-update-error" }, error: null };
    mockSelectResults.email_broadcasts = { data: null, error: { message: "Mark sent failed" } };

    const formData = new FormData();
    formData.set("subject", "Camp Update");
    formData.set("body", "Hello everyone");

    const result = await sendBroadcast(formData);

    expect(result).toEqual({ success: true, sent: 1, failed: 0, total: 1 });
  });

  it("returns not authenticated when user session missing", async () => {
    vi.mocked(createClient).mockResolvedValueOnce({
      from: mockFrom,
      auth: { getUser: vi.fn(() => Promise.resolve({ data: { user: null } })) },
    } as never);

    const result = await sendBroadcast(new FormData());
    expect(result).toEqual({ error: "Not authenticated" });
  });

  it("returns admin access required for non-admin profiles", async () => {
    // getUser returns valid user from default mock, but profile role fails check
    const queries = await import("@/lib/queries");
    vi.mocked(queries.getProfileById).mockResolvedValueOnce({
      data: { id: "member-1", role: "member" },
      error: null,
    } as never);

    const result = await sendBroadcast(new FormData());
    expect(result).toEqual({ error: "Admin access required" });
  });
});

describe("sendSegmentBroadcast", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const key of Object.keys(tableChains)) delete tableChains[key];
    for (const key of Object.keys(mockSelectResults)) delete mockSelectResults[key];
    for (const key of Object.keys(mockSingleResults)) delete mockSingleResults[key];
  });

  it("returns error for invalid segment key", async () => {
    mockSingleResults.profiles = { data: { id: "admin-1", role: "admin" }, error: null };

    const formData = new FormData();
    formData.set("subject", "Test");
    formData.set("body", "Body");
    formData.set("segmentKey", "not-a-segment");

    const result = await sendSegmentBroadcast(formData);
    expect(result).toEqual({ error: 'Invalid segment key: "not-a-segment"' });
  });

  it("returns validation error when required fields are missing", async () => {
    mockSingleResults.profiles = { data: { id: "admin-1", role: "admin" }, error: null };
    const formData = new FormData();
    formData.set("subject", "Test");
    // no body or segmentKey
    const result = await sendSegmentBroadcast(formData);
    expect(result).toEqual({ error: "Subject, body, and segment are required" });
  });

  it("returns not configured when segment env id is missing", async () => {
    mockSingleResults.profiles = { data: { id: "admin-1", role: "admin" }, error: null };
    const formData = new FormData();
    formData.set("subject", "Test");
    formData.set("body", "Body");
    formData.set("segmentKey", "allMembers");
    const result = await sendSegmentBroadcast(formData);
    expect(result.error).toContain("not configured");
  });
});

describe("template preview helpers", () => {
  it("returns null for unknown preview template ids", async () => {
    await expect(getEmailPreviewHtml("not-real" as never)).resolves.toBeNull();
    await expect(getEmailCmsPreview("not-real" as never)).resolves.toBeNull();
  });
});

describe("admin email management actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const key of Object.keys(tableChains)) {
      delete tableChains[key];
    }
    for (const key of Object.keys(mockSelectResults)) {
      delete mockSelectResults[key];
    }
    for (const key of Object.keys(mockSingleResults)) {
      delete mockSingleResults[key];
    }
  });

  it("returns segment counts and nulls failed count queries", async () => {
    mockSelectResults.member_dues_status = { data: null, count: 4, error: null } as never;
    mockSelectResults.profiles = { data: null, count: 9, error: null } as never;
    mockSelectResults.member_camp_years = {
      data: null,
      count: null,
      error: { code: "PGRST500", message: "camp year count failed", details: "timeout" },
    } as never;
    mockSelectResults.summer_camp_rsvps = { data: null, count: 2, error: null } as never;

    const result = await getSegmentCounts();

    expect(result).toEqual({
      success: true,
      data: {
        unpaidDues: 4,
        rvFeesOwed: 4,
        admins: 9,
        allMembers: 9,
        hasntLoggedIn: null,
        outstandingRsvp: null,
        needsTicket: null,
        attendingBuildWeek: null,
        attendingSummerCamp: 2,
        hasUnsignedDocuments: null,
      },
    });
    expect(getTableChain("member_camp_years").is).toHaveBeenCalledWith("ticket_status", null);
  });

  it("runs super-admin contact sync actions", async () => {
    mockSingleResults.profiles = {
      data: { role: "admin", admin_roles: ["super_admin"], is_developer: false },
      error: null,
    };

    await expect(triggerContactSync()).resolves.toEqual({ success: true, data: { synced: 10, failed: 0 } });
    await expect(setupContactSync()).resolves.toEqual({ success: true, data: {} });
  });

  it("syncs email templates for super admins", async () => {
    mockSingleResults.profiles = {
      data: { role: "admin", admin_roles: ["super_admin"], is_developer: false },
      error: null,
    };

    await expect(syncEmailTemplates()).resolves.toEqual({ success: true, data: { synced: 5, failed: 0 } });
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// Additional mocks (hoisted by Vitest before all imports)
// ──────────────────────────────────────────────────────────────────────────────

vi.mock("@/lib/analytics", () => ({
  track: vi.fn(),
  EVENTS: {
    BROADCAST_SENT: "broadcast_sent",
    SEGMENT_BROADCAST_SENT: "segment_broadcast_sent",
  },
}));

vi.mock("@/lib/auth/abilities", () => ({
  isSuperAdmin: vi.fn(() => true),
  getAdminRolesFromProfile: vi.fn(() => []),
}));

vi.mock("@/types/segments", () => ({
  SEGMENT_KEYS: ["unpaidDues", "allMembers"],
  SEGMENT_ENV_MAP: {
    unpaidDues: "seg-unpaid-123",
    allMembers: "",
  },
}));

// ──────────────────────────────────────────────────────────────────────────────
// getFilteredRecipients — isAttending / isBuildWeek branches
// ──────────────────────────────────────────────────────────────────────────────

describe("getFilteredRecipients — isAttending/isBuildWeek branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const key of Object.keys(tableChains)) delete tableChains[key];
    for (const key of Object.keys(mockSelectResults)) delete mockSelectResults[key];
  });

  it("returns empty array when isAttending=true but no camp year records", async () => {
    mockSelectResults.member_camp_years = { data: [], error: null };
    mockSelectResults.profiles = { data: [{ id: "p1", email: "p1@test.com" }], error: null };

    const result = await getFilteredRecipients({ isAttending: true });

    expect(result).toEqual([]);
  });

  it("excludes attending members when isAttending=false", async () => {
    mockSelectResults.member_camp_years = { data: [{ user_id: "u1" }], error: null };
    mockSelectResults.profiles = {
      data: [
        { id: "u1", name: "Attending", email: "u1@test.com" },
        { id: "u2", name: "Not Attending", email: "u2@test.com" },
      ],
      error: null,
    };

    const result = await getFilteredRecipients({ isAttending: false });

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("u2");
  });

  it("includes all profiles when isAttending=false but no camp year records (empty attending set)", async () => {
    mockSelectResults.member_camp_years = { data: [], error: null };
    mockSelectResults.profiles = { data: [{ id: "u1", email: "u1@test.com" }], error: null };

    const result = await getFilteredRecipients({ isAttending: false });

    expect(result).toHaveLength(1);
  });

  it("applies is_build_week filter when isBuildWeek provided", async () => {
    mockSelectResults.member_camp_years = { data: [{ user_id: "u1" }], error: null };
    mockSelectResults.profiles = { data: [{ id: "u1", email: "u1@test.com" }], error: null };

    const result = await getFilteredRecipients({ isBuildWeek: true });

    expect(result).toHaveLength(1);
    const campChain = getTableChain("member_camp_years");
    expect(campChain.eq).toHaveBeenCalledWith("is_build_week", true);
  });

  it("throws when member_camp_years query fails", async () => {
    mockSelectResults.member_camp_years = { data: null, error: { message: "Camp year error" } };

    await expect(getFilteredRecipients({ isAttending: true })).rejects.toEqual({ message: "Camp year error" });
  });

  it("throws when member_tag_assignments query fails", async () => {
    mockSelectResults.member_tag_assignments = { data: null, error: { message: "Tag error" } };

    await expect(getFilteredRecipients({ tagIds: ["tag-1"] })).rejects.toEqual({ message: "Tag error" });
  });

  it("applies campYearUserIds as .in filter when isAttending=true and results exist", async () => {
    mockSelectResults.member_camp_years = { data: [{ user_id: "u1" }], error: null };
    mockSelectResults.profiles = { data: [{ id: "u1", email: "u1@test.com" }], error: null };

    const result = await getFilteredRecipients({ isAttending: true });

    // campYearUserIds is ["u1"] and isAttending !== false → .in("id", ["u1"]) applied
    const profilesChain = getTableChain("profiles");
    expect(profilesChain.in).toHaveBeenCalledWith("id", ["u1"]);
    expect(result).toHaveLength(1);
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// sendBroadcast — branch coverage
// ──────────────────────────────────────────────────────────────────────────────

describe("sendBroadcast — branch coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const key of Object.keys(tableChains)) delete tableChains[key];
    for (const key of Object.keys(mockSelectResults)) delete mockSelectResults[key];
    for (const key of Object.keys(mockSingleResults)) delete mockSingleResults[key];
    for (const key of Object.keys(mockInsertResults)) delete mockInsertResults[key];
  });

  it("returns error when not authenticated", async () => {
    const { createClient } = await import("@/lib/supabase/server");
    vi.mocked(createClient).mockResolvedValueOnce({
      from: mockFrom,
      auth: { getUser: vi.fn(() => Promise.resolve({ data: { user: null } })) },
    } as never);

    const formData = new FormData();
    formData.set("subject", "Test");
    formData.set("body", "Hello");

    const result = await sendBroadcast(formData);

    expect(result).toEqual({ error: "Not authenticated" });
  });

  it("returns error when user is not admin", async () => {
    const { getProfileById } = await import("@/lib/queries");
    vi.mocked(getProfileById).mockResolvedValueOnce({ data: { id: "user-1", role: "member" }, error: null } as never);

    const formData = new FormData();
    formData.set("subject", "Test");
    formData.set("body", "Hello");

    const result = await sendBroadcast(formData);

    expect(result).toEqual({ error: "Admin access required" });
  });

  it("returns error when filter JSON is invalid", async () => {
    const formData = new FormData();
    formData.set("subject", "Test");
    formData.set("body", "Hello");
    formData.set("filter", "not-valid{json");

    const result = await sendBroadcast(formData);

    expect(result).toEqual({ error: "Invalid filter JSON" });
  });

  it("returns error when filter schema validation fails", async () => {
    const formData = new FormData();
    formData.set("subject", "Test");
    formData.set("body", "Hello");
    formData.set("filter", JSON.stringify({ status: "not-an-array" }));

    const result = await sendBroadcast(formData);

    expect(result.error).toBeTruthy();
  });

  it("returns error when getFilteredRecipients throws a non-Error", async () => {
    mockSelectResults.member_tag_assignments = { data: null, error: { message: "Tag DB failure" } };

    const formData = new FormData();
    formData.set("subject", "Test");
    formData.set("body", "Hello");
    formData.set("filter", JSON.stringify({ tagIds: ["tag-1"] }));

    const result = await sendBroadcast(formData);

    // non-Error thrown → falls back to generic message
    expect(result).toEqual({ error: "Failed to fetch recipients" });
  });

  it("returns error when getFilteredRecipients throws an Error instance", async () => {
    // Temporarily make listProfiles blow up by trashing the profiles chain
    mockSelectResults.profiles = { data: null, error: new Error("Profiles query exploded") };
    // Force tagIds so the code reaches the profiles query step via campYear path
    mockSelectResults.member_camp_years = { data: null, error: new Error("Camp year exploded") };

    const formData = new FormData();
    formData.set("subject", "Test");
    formData.set("body", "Hello");
    formData.set("filter", JSON.stringify({ isAttending: true }));

    const result = await sendBroadcast(formData);

    expect(result.error).toBeTruthy();
  });

  it("returns error when broadcast record insert fails", async () => {
    mockSelectResults.profiles = { data: [{ id: "u1", email: "u1@test.com", name: "User 1" }], error: null };
    mockInsertResults.email_broadcasts = { data: null, error: { message: "Insert failed" } };

    const formData = new FormData();
    formData.set("subject", "Test");
    formData.set("body", "Hello");

    const result = await sendBroadcast(formData);

    expect(result).toEqual({ error: "Insert failed" });
  });

  it("logs error when recipient insert fails but still completes broadcast", async () => {
    const { logError } = await import("@/lib/errors/logger");
    mockSelectResults.profiles = {
      data: [{ id: "u1", email: "u1@test.com", name: "User", first_name: "User" }],
      error: null,
    };
    mockInsertResults.email_broadcasts = { data: { id: "bc-1" }, error: null };
    mockInsertResults.email_broadcast_recipients = { data: null, error: { message: "Recipient insert failed" } };

    const formData = new FormData();
    formData.set("subject", "Test");
    formData.set("body", "Hello");

    const result = await sendBroadcast(formData);

    expect(result).toEqual({ success: true, sent: 1, failed: 0, total: 1 });
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Recipient insert failed" }),
      expect.objectContaining({ action: "sendBroadcast.insertRecipients" }),
    );
  });

  it("detects HTML body and sets body_html instead of body", async () => {
    mockSelectResults.profiles = {
      data: [{ id: "u1", email: "u1@test.com", name: "User", first_name: "User" }],
      error: null,
    };
    mockInsertResults.email_broadcasts = { data: { id: "bc-1" }, error: null };

    const formData = new FormData();
    formData.set("subject", "Test");
    formData.set("body", "<p>Hello</p>");

    await sendBroadcast(formData);

    const broadcastChain = getTableChain("email_broadcasts");
    expect(broadcastChain.insert).toHaveBeenCalledWith(
      expect.objectContaining({ body: "", body_html: "<p>Hello</p>" }),
    );
  });

  it("returns error when ensureContactsInAudience throws", async () => {
    const { ensureContactsInAudience } = await import("@/lib/email/resend-broadcasts");
    vi.mocked(ensureContactsInAudience).mockRejectedValueOnce(new Error("Audience error"));

    mockSelectResults.profiles = { data: [{ id: "u1", email: "u1@test.com", name: "User" }], error: null };
    mockInsertResults.email_broadcasts = { data: { id: "bc-1" }, error: null };

    const formData = new FormData();
    formData.set("subject", "Test");
    formData.set("body", "Hello");

    const result = await sendBroadcast(formData);

    expect(result).toEqual({ error: "Audience error" });
  });

  it("logs error when update sent_at fails but still returns success", async () => {
    const { logError } = await import("@/lib/errors/logger");
    mockSelectResults.profiles = {
      data: [{ id: "u1", email: "u1@test.com", name: "User", first_name: "User" }],
      error: null,
    };
    mockInsertResults.email_broadcasts = { data: { id: "bc-1" }, error: null };
    // The update chain resolves via chain.then → mockSelectResults.email_broadcasts
    mockSelectResults.email_broadcasts = { data: null, error: { message: "Update sent_at failed" } };

    const formData = new FormData();
    formData.set("subject", "Test");
    formData.set("body", "Hello");

    const result = await sendBroadcast(formData);

    expect(result).toEqual({ success: true, sent: 1, failed: 0, total: 1 });
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Update sent_at failed" }),
      expect.objectContaining({ action: "sendBroadcast.markSent" }),
    );
  });

  it("returns success on full happy path", async () => {
    mockSelectResults.profiles = {
      data: [{ id: "u1", email: "u1@test.com", name: "User", first_name: "User" }],
      error: null,
    };
    mockInsertResults.email_broadcasts = { data: { id: "bc-1" }, error: null };

    const formData = new FormData();
    formData.set("subject", "Test Subject");
    formData.set("body", "Hello everyone");

    const result = await sendBroadcast(formData);

    expect(result).toEqual({ success: true, sent: 1, failed: 0, total: 1 });
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// sendSegmentBroadcast — branch coverage
// ──────────────────────────────────────────────────────────────────────────────

describe("sendSegmentBroadcast — branch coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const key of Object.keys(tableChains)) delete tableChains[key];
    for (const key of Object.keys(mockSelectResults)) delete mockSelectResults[key];
    for (const key of Object.keys(mockSingleResults)) delete mockSingleResults[key];
  });

  it("returns error when not authenticated", async () => {
    const { createClient } = await import("@/lib/supabase/server");
    vi.mocked(createClient).mockResolvedValueOnce({
      from: mockFrom,
      auth: { getUser: vi.fn(() => Promise.resolve({ data: { user: null } })) },
    } as never);

    const result = await sendSegmentBroadcast(new FormData());

    expect(result).toEqual({ error: "Not authenticated" });
  });

  it("returns error when user is not admin", async () => {
    const { getProfileById } = await import("@/lib/queries");
    vi.mocked(getProfileById).mockResolvedValueOnce({ data: { id: "user-1", role: "member" }, error: null } as never);

    const result = await sendSegmentBroadcast(new FormData());

    expect(result).toEqual({ error: "Admin access required" });
  });

  it("returns error when subject, body, or segmentKey are missing", async () => {
    const formData = new FormData();
    formData.set("subject", "Test");
    // body and segmentKey omitted

    const result = await sendSegmentBroadcast(formData);

    expect(result).toEqual({ error: "Subject, body, and segment are required" });
  });

  it("returns error for an invalid segment key", async () => {
    const formData = new FormData();
    formData.set("subject", "Test");
    formData.set("body", "Hello");
    formData.set("segmentKey", "invalid_key_xyz");

    const result = await sendSegmentBroadcast(formData);

    expect(result).toEqual({ error: 'Invalid segment key: "invalid_key_xyz"' });
  });

  it("returns error when segment is not configured (empty ID)", async () => {
    const formData = new FormData();
    formData.set("subject", "Test");
    formData.set("body", "Hello");
    formData.set("segmentKey", "allMembers"); // SEGMENT_ENV_MAP.allMembers = ""

    const result = await sendSegmentBroadcast(formData);

    expect(result).toEqual({
      error: 'Segment "allMembers" is not configured. Run contact sync setup first.',
    });
  });

  it("returns error when createAndSendBroadcast throws", async () => {
    const { createAndSendBroadcast } = await import("@/lib/email/resend-broadcasts");
    vi.mocked(createAndSendBroadcast).mockRejectedValueOnce(new Error("Resend API error"));

    const formData = new FormData();
    formData.set("subject", "Test");
    formData.set("body", "Hello");
    formData.set("segmentKey", "unpaidDues");

    const result = await sendSegmentBroadcast(formData);

    expect(result).toEqual({ error: "Resend API error" });
  });

  it("returns success for a fully valid segment broadcast", async () => {
    const formData = new FormData();
    formData.set("subject", "Test Subject");
    formData.set("body", "Hello everyone");
    formData.set("segmentKey", "unpaidDues");

    const result = await sendSegmentBroadcast(formData);

    expect(result).toEqual({ success: true });
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// getSegmentCounts — branch coverage
// ──────────────────────────────────────────────────────────────────────────────

describe("getSegmentCounts — branch coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const key of Object.keys(tableChains)) delete tableChains[key];
    for (const key of Object.keys(mockSelectResults)) delete mockSelectResults[key];
    mockSelectResults.member_dues_status = { count: 5, error: null };
    mockSelectResults.profiles = { count: 10, error: null };
    mockSelectResults.member_camp_years = { count: 3, error: null };
    mockSelectResults.summer_camp_rsvps = { count: 8, error: null };
  });

  it("returns structured segment counts on success", async () => {
    const result = await getSegmentCounts();

    expect(result.success).toBe(true);
    assert(result.success);
    expect(result.data).toMatchObject({
      unpaidDues: expect.any(Number),
      admins: expect.any(Number),
      allMembers: expect.any(Number),
      hasntLoggedIn: null,
      outstandingRsvp: null,
      hasUnsignedDocuments: null,
    });
  });

  it("returns null for a failing segment and logs the error", async () => {
    const { logError } = await import("@/lib/errors/logger");
    mockSelectResults.summer_camp_rsvps = {
      count: null,
      error: { message: "Query failed", code: "42P01", details: "table missing" },
    };

    const result = await getSegmentCounts();

    expect(result.success).toBe(true);
    assert(result.success);
    expect(result.data?.attendingSummerCamp).toBeNull();
    expect(logError).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({ action: "getSegmentCounts" }));
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// triggerContactSync — branch coverage
// ──────────────────────────────────────────────────────────────────────────────

describe("triggerContactSync — branch coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const key of Object.keys(tableChains)) delete tableChains[key];
    for (const key of Object.keys(mockSingleResults)) delete mockSingleResults[key];
    mockSingleResults.profiles = {
      data: { role: "super_admin", admin_roles: ["super_admin"], is_developer: false },
      error: null,
    };
  });

  it("returns success when super admin triggers contact sync", async () => {
    const result = await triggerContactSync();

    expect(result.success).toBe(true);
    assert(result.success);
    expect(result.data).toMatchObject({ synced: 10, failed: 0 });
  });

  it("returns failure when user is not super admin", async () => {
    const { isSuperAdmin } = await import("@/lib/auth/abilities");
    vi.mocked(isSuperAdmin).mockReturnValueOnce(false);

    const result = await triggerContactSync();

    expect(result.success).toBe(false);
    assert(!result.success);
    expect(result.error).toContain("Super admin");
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// setupContactSync — branch coverage
// ──────────────────────────────────────────────────────────────────────────────

describe("setupContactSync — branch coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const key of Object.keys(tableChains)) delete tableChains[key];
    for (const key of Object.keys(mockSingleResults)) delete mockSingleResults[key];
    mockSingleResults.profiles = {
      data: { role: "super_admin", admin_roles: ["super_admin"], is_developer: false },
      error: null,
    };
  });

  it("returns success when super admin sets up contact sync", async () => {
    const result = await setupContactSync();

    expect(result.success).toBe(true);
  });

  it("returns failure when user is not super admin", async () => {
    const { isSuperAdmin } = await import("@/lib/auth/abilities");
    vi.mocked(isSuperAdmin).mockReturnValueOnce(false);

    const result = await setupContactSync();

    expect(result.success).toBe(false);
    assert(!result.success);
    expect(result.error).toContain("Super admin");
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// syncEmailTemplates — branch coverage
// ──────────────────────────────────────────────────────────────────────────────

describe("syncEmailTemplates — branch coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const key of Object.keys(tableChains)) delete tableChains[key];
    for (const key of Object.keys(mockSingleResults)) delete mockSingleResults[key];
    mockSingleResults.profiles = {
      data: { role: "super_admin", admin_roles: ["super_admin"], is_developer: false },
      error: null,
    };
  });

  it("returns success when super admin syncs email templates", async () => {
    const result = await syncEmailTemplates();

    expect(result.success).toBe(true);
    assert(result.success);
    expect(result.data).toMatchObject({ synced: 5, failed: 0 });
  });

  it("returns failure when user is not super admin", async () => {
    const { isSuperAdmin } = await import("@/lib/auth/abilities");
    vi.mocked(isSuperAdmin).mockReturnValueOnce(false);

    const result = await syncEmailTemplates();

    expect(result.success).toBe(false);
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// getEmailPreviewHtml — branch coverage
// ──────────────────────────────────────────────────────────────────────────────

describe("getEmailPreviewHtml — branch coverage", () => {
  it("returns null when template id is not found", async () => {
    const result = await getEmailPreviewHtml("nonexistent-id" as never);

    expect(result).toBeNull();
  });

  it("renders and returns HTML when template is found", async () => {
    const { EMAIL_PREVIEW_TEMPLATES } = await import("@/lib/email/preview-config");
    const mockTemplate = { id: "preview-test", getElement: vi.fn(() => "mock-element") };
    (EMAIL_PREVIEW_TEMPLATES as unknown[]).push(mockTemplate);

    const result = await getEmailPreviewHtml("preview-test" as never);

    expect(result).toBe("<html>mock</html>");
    (EMAIL_PREVIEW_TEMPLATES as unknown[]).pop();
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// getEmailCmsPreview — branch coverage
// ──────────────────────────────────────────────────────────────────────────────

describe("getEmailCmsPreview — branch coverage", () => {
  it("returns null when template id is not found", async () => {
    const result = await getEmailCmsPreview("nonexistent-id" as never);

    expect(result).toBeNull();
  });

  it("returns cmsAvailable=false when templateDraft is null", async () => {
    const { EMAIL_PREVIEW_TEMPLATES } = await import("@/lib/email/preview-config");
    const mockTemplate = { id: "cms-test", getElement: vi.fn((_props?: unknown) => "mock-element") };
    (EMAIL_PREVIEW_TEMPLATES as unknown[]).push(mockTemplate);

    // fetchEmailTemplateDraft returns null by default

    const result = await getEmailCmsPreview("cms-test" as never);

    expect(result).not.toBeNull();
    expect(result?.cmsAvailable).toBe(false);
    expect(result?.storyId).toBeNull();
    expect(result?.templateContent).toBeNull();
    (EMAIL_PREVIEW_TEMPLATES as unknown[]).pop();
  });

  it("returns cmsAvailable=true when templateDraft is present", async () => {
    const { EMAIL_PREVIEW_TEMPLATES } = await import("@/lib/email/preview-config");
    const { fetchEmailTemplateDraft } = await import("@/lib/storyblok/email-content");
    const mockTemplate = { id: "cms-test-2", getElement: vi.fn((_props?: unknown) => "mock-element") };
    (EMAIL_PREVIEW_TEMPLATES as unknown[]).push(mockTemplate);
    vi.mocked(fetchEmailTemplateDraft).mockResolvedValueOnce({ storyId: 42, content: { subject: "Test" } } as never);

    const result = await getEmailCmsPreview("cms-test-2" as never);

    expect(result?.cmsAvailable).toBe(true);
    expect(result?.storyId).toBe(42);
    (EMAIL_PREVIEW_TEMPLATES as unknown[]).pop();
  });

  it("re-throws when storyblok fetch fails", async () => {
    const { EMAIL_PREVIEW_TEMPLATES } = await import("@/lib/email/preview-config");
    const { fetchEmailBaseContent } = await import("@/lib/storyblok/email-content");
    const mockTemplate = { id: "cms-throws", getElement: vi.fn((_props?: unknown) => "mock-element") };
    (EMAIL_PREVIEW_TEMPLATES as unknown[]).push(mockTemplate);
    vi.mocked(fetchEmailBaseContent).mockRejectedValueOnce(new Error("Storyblok down"));

    await expect(getEmailCmsPreview("cms-throws" as never)).rejects.toThrow("Storyblok down");
    (EMAIL_PREVIEW_TEMPLATES as unknown[]).pop();
  });
});

// ---------------------------------------------------------------------------
// Branch coverage: getSegmentCounts — count null (branch 41) and error.message null (branch 47)
// ---------------------------------------------------------------------------

describe("getSegmentCounts — count null and error.message null branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const key of Object.keys(tableChains)) delete tableChains[key];
    for (const key of Object.keys(mockSelectResults)) delete mockSelectResults[key];
    mockSelectResults.member_dues_status = { count: 5, error: null };
    mockSelectResults.profiles = { count: 10, error: null };
    mockSelectResults.member_camp_years = { count: 3, error: null };
    mockSelectResults.summer_camp_rsvps = { count: 8, error: null };
  });

  // Branch 41 side 1: r.count ?? 0 right side — count is null with no error
  it("uses 0 when count is null with no error (branch 41 right side ?? 0)", async () => {
    // Override one table with count=null, error=null → r.count ?? 0 fires
    mockSelectResults.member_dues_status = { count: null, error: null };

    const result = await getSegmentCounts();

    expect(result.success).toBe(true);
    assert(result.success);
    expect(result.data?.unpaidDues).toBe(0); // null ?? 0 = 0
  });

  // Branch 47 side 1: r.error.message || "Segment count query failed..." right side — message is null
  it("uses fallback message when error.message is null (branch 47 right side)", async () => {
    const { logError } = await import("@/lib/errors/logger");
    // error.message is null → || "..." right side fires (branch 47)
    mockSelectResults.summer_camp_rsvps = {
      count: null,
      error: { message: null, code: "42P01", details: "table gone" },
    };

    const result = await getSegmentCounts();

    expect(result.success).toBe(true);
    assert(result.success);
    expect(result.data?.attendingSummerCamp).toBeNull();
    expect(logError).toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Branch coverage: sendBroadcast — firstName "" fallback (branch 37 side 2)
// ---------------------------------------------------------------------------

describe("sendBroadcast — firstName empty string fallback branch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const key of Object.keys(tableChains)) delete tableChains[key];
    for (const key of Object.keys(mockSelectResults)) delete mockSelectResults[key];
    for (const key of Object.keys(mockSingleResults)) delete mockSingleResults[key];
    for (const key of Object.keys(mockInsertResults)) delete mockInsertResults[key];
  });

  // Branch 37 side 2: first_name is null AND name is null → || "" fires (empty string used)
  it("uses empty string firstName when both first_name and name are null (branch 37 side 2)", async () => {
    // Recipients with no first_name and no name
    mockSelectResults.profiles = {
      data: [{ id: "u-noname", email: "noname@test.com", name: null, first_name: null }],
      error: null,
    };
    mockInsertResults.email_broadcasts = { data: { id: "bc-noname-1" }, error: null };

    const formData = new FormData();
    formData.set("subject", "Test");
    formData.set("body", "Hello");

    const result = await sendBroadcast(formData);

    // Should succeed (empty firstName is valid for Resend)
    expect(result).toEqual({ success: true, sent: 1, failed: 0, total: 1 });
  });
});

// ---------------------------------------------------------------------------
// Branch coverage: sendSegmentBroadcast — non-Error thrown (branch 56 side 1)
// ---------------------------------------------------------------------------

describe("sendSegmentBroadcast — non-Error throw branch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const key of Object.keys(tableChains)) delete tableChains[key];
    for (const key of Object.keys(mockSelectResults)) delete mockSelectResults[key];
    for (const key of Object.keys(mockSingleResults)) delete mockSingleResults[key];
  });

  // Branch 56 side 1: error thrown is NOT an Error instance → "Failed to send segment broadcast"
  it("returns fallback message when non-Error is thrown (branch 56 side 1 false branch)", async () => {
    const { createAndSendBroadcast } = await import("@/lib/email/resend-broadcasts");
    // Throw a plain object, not an Error instance → instanceof Error = false
    vi.mocked(createAndSendBroadcast).mockRejectedValueOnce("network timeout string");

    const formData = new FormData();
    formData.set("subject", "Test");
    formData.set("body", "Hello");
    formData.set("segmentKey", "unpaidDues");

    const result = await sendSegmentBroadcast(formData);

    expect(result).toEqual({ error: "Failed to send segment broadcast" });
  });
});

// ---------------------------------------------------------------------------
// Branch coverage: getFilteredRecipients — null data / error paths
// ---------------------------------------------------------------------------

describe("getFilteredRecipients — null data and error fallback branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const key of Object.keys(tableChains)) delete tableChains[key];
    for (const key of Object.keys(mockSelectResults)) delete mockSelectResults[key];
  });

  it("throws when memberIds query returns an error (line 47 if-TRUE arm)", async () => {
    mockSelectResults.profiles = { data: null, error: { message: "profiles error" } };

    await expect(getFilteredRecipients({ memberIds: ["m1"] })).rejects.toEqual({ message: "profiles error" });
  });

  it("returns [] when memberIds query returns null data with no error (line 48 || right arm)", async () => {
    // mockSelectResults.profiles not set → defaults to { data: null, error: null }
    const result = await getFilteredRecipients({ memberIds: ["m1"] });
    expect(result).toEqual([]);
  });

  it("handles null assignments in tagIds path (line 59 || right arm)", async () => {
    // assignments=null, error=null → null || [] = [] → tagUserIds=[] → return []
    mockSelectResults.member_tag_assignments = { data: null, error: null };
    const result = await getFilteredRecipients({ tagIds: ["tag-1"] });
    expect(result).toEqual([]);
  });

  it("handles null cyData in isAttending path (line 79 || right arm)", async () => {
    // cyData=null, error=null → null || [] = [] → campYearUserIds=[] → isAttending=true → return []
    mockSelectResults.member_camp_years = { data: null, error: null };
    const result = await getFilteredRecipients({ isAttending: true });
    expect(result).toEqual([]);
  });

  it("returns [] when main profiles query returns null data with no error (line 117 || right arm)", async () => {
    // No special filters — falls through to main query; data=null, error=null → null || [] = []
    mockSelectResults.profiles = { data: null, error: null };
    const result = await getFilteredRecipients({});
    expect(result).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Branch coverage: getAvailableTags — null data (line 291 || right arm)
// ---------------------------------------------------------------------------

describe("getAvailableTags — null data fallback branch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const key of Object.keys(tableChains)) delete tableChains[key];
    for (const key of Object.keys(mockSelectResults)) delete mockSelectResults[key];
  });

  it("returns [] when member_tags query returns null data with no error (line 291 || right arm)", async () => {
    // data=null, error=null → null || [] = []
    mockSelectResults.member_tags = { data: null, error: null };
    const result = await getAvailableTags();
    expect(result).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Branch coverage: searchMembers — null data (line 320 || right arm)
// ---------------------------------------------------------------------------

describe("searchMembers — null data fallback branch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const key of Object.keys(tableChains)) delete tableChains[key];
    for (const key of Object.keys(mockSelectResults)) delete mockSelectResults[key];
  });

  it("returns [] when profiles query returns null data with no error (line 320 || right arm)", async () => {
    // data=null, error=null → null || [] = []
    mockSelectResults.profiles = { data: null, error: null };
    const result = await searchMembers("test");
    expect(result).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Branch coverage: sendBroadcast — broadcastError with no message (line 194)
//                                  and non-Error thrown (line 249)
// ---------------------------------------------------------------------------

describe("sendBroadcast — broadcastError no-message and non-Error throw branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const key of Object.keys(tableChains)) delete tableChains[key];
    for (const key of Object.keys(mockSelectResults)) delete mockSelectResults[key];
    for (const key of Object.keys(mockSingleResults)) delete mockSingleResults[key];
    for (const key of Object.keys(mockInsertResults)) delete mockInsertResults[key];
  });

  it("uses fallback message when broadcastError has no message property (line 194 || right arm)", async () => {
    mockSelectResults.profiles = { data: [{ id: "u1", email: "u1@test.com", name: "User" }], error: null };
    // error object with no message property → broadcastError.message = undefined → || fallback
    mockInsertResults.email_broadcasts = { data: null, error: {} };

    const formData = new FormData();
    formData.set("subject", "Test");
    formData.set("body", "Hello");

    const result = await sendBroadcast(formData);

    expect(result).toEqual({ error: "Failed to create broadcast record" });
  });

  it("uses fallback message when non-Error is thrown by ensureContactsInAudience (line 249 cond-expr FALSE)", async () => {
    const { ensureContactsInAudience } = await import("@/lib/email/resend-broadcasts");
    // Throw a non-Error (plain string) → instanceof Error = false → "Failed to send broadcast"
    vi.mocked(ensureContactsInAudience).mockRejectedValueOnce("plain string error");

    mockSelectResults.profiles = { data: [{ id: "u1", email: "u1@test.com", name: "User" }], error: null };
    mockInsertResults.email_broadcasts = { data: { id: "bc-1" }, error: null };

    const formData = new FormData();
    formData.set("subject", "Test");
    formData.set("body", "Hello");

    const result = await sendBroadcast(formData);

    expect(result).toEqual({ error: "Failed to send broadcast" });
  });
});
