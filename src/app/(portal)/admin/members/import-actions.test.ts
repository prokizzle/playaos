import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(),
  createServiceClient: vi.fn(),
}));

vi.mock("@/lib/cache", () => ({
  invalidate: { adminProfiles: vi.fn() },
}));

vi.mock("@/lib/email/resend-broadcasts", () => ({
  createAudienceWithContacts: vi.fn(),
  createAndSendBroadcast: vi.fn(),
}));

vi.mock("@react-email/components", () => ({
  render: vi.fn(() => "<html>rendered</html>"),
}));

vi.mock("@/lib/email/templates/bulk-import-welcome", () => ({
  BulkImportWelcomeEmail: vi.fn(() => null),
}));

vi.mock("@/lib/storyblok/email-content", () => ({
  getEmailSendProps: vi.fn((_id: string, _vars: Record<string, string>, opts?: { defaultSubject?: string }) =>
    Promise.resolve({
      subject: opts?.defaultSubject ?? "Welcome to the New Waffles & House Portal",
      baseContent: null,
      templateContent: null,
    }),
  ),
}));

import type { ImportRow } from "@/lib/csv/parse";
import { createAndSendBroadcast, createAudienceWithContacts } from "@/lib/email/resend-broadcasts";
import { createClient, createServiceClient } from "@/lib/supabase/server";

import { bulkCreateUsers, sendWelcomeBroadcast, validateImportEmails } from "./import-actions";

describe("validateImportEmails", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns empty duplicates when no emails exist in DB", async () => {
    const mockAuth = { auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } } }) } };
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);

    const mockIn = vi.fn().mockResolvedValue({ data: [], error: null });
    const mockSelect = vi.fn(() => ({ in: mockIn }));
    const mockFrom = vi.fn(() => ({ select: mockSelect }));
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createServiceClient).mockReturnValue({ from: mockFrom } as any);

    const result = await validateImportEmails(["alice@example.com", "bob@example.com"]);

    expect(result).toHaveProperty("duplicates");
    if ("duplicates" in result) {
      expect(result.duplicates).toEqual([]);
    }
    expect(mockIn).toHaveBeenCalledWith("email", ["alice@example.com", "bob@example.com"]);
  });

  it("returns duplicates when emails already exist", async () => {
    const mockAuth = { auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } } }) } };
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);

    const mockIn = vi.fn().mockResolvedValue({
      data: [{ email: "alice@example.com" }],
      error: null,
    });
    const mockSelect = vi.fn(() => ({ in: mockIn }));
    const mockFrom = vi.fn(() => ({ select: mockSelect }));
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createServiceClient).mockReturnValue({ from: mockFrom } as any);

    const result = await validateImportEmails(["alice@example.com", "bob@example.com"]);

    expect(result).toHaveProperty("duplicates");
    if ("duplicates" in result) {
      expect(result.duplicates).toEqual(["alice@example.com"]);
    }
  });

  it("returns error when not authenticated", async () => {
    const mockAuth = { auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null } }) } };
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);

    const result = await validateImportEmails(["alice@example.com"]);

    expect(result).toEqual({ error: "Not authenticated" });
  });
});

describe("bulkCreateUsers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("creates auth users and updates profiles", async () => {
    const mockAuth = {
      auth: {
        getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } } }),
      },
    };
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);

    const mockCreateUser = vi.fn().mockResolvedValue({
      data: { user: { id: "new-user-1" } },
      error: null,
    });
    const mockEq = vi.fn().mockResolvedValue({ error: null });
    const mockUpdate = vi.fn().mockReturnValue({ eq: mockEq });
    const mockFrom = vi.fn(() => ({ update: mockUpdate }));

    vi.mocked(createServiceClient).mockReturnValue({
      auth: { admin: { createUser: mockCreateUser } },
      from: mockFrom,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    } as any);

    const rows: ImportRow[] = [{ name: "Alice", email: "alice@example.com", role: "member", status: "active" }];

    const result = await bulkCreateUsers(rows);

    expect(result).toEqual({ created: 1, failed: 0, errors: [] });
    expect(mockCreateUser).toHaveBeenCalledWith({
      email: "alice@example.com",
      email_confirm: true,
      user_metadata: { name: "Alice" },
    });
    expect(mockUpdate).toHaveBeenCalledWith({
      name: "Alice",
      phone: null,
      playa_name: null,
      attending_this_year: null,
      role: "member",
      status: "active",
    });
  });

  it("tracks failures and continues", async () => {
    const mockAuth = {
      auth: {
        getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } } }),
      },
    };
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);

    const mockCreateUser = vi
      .fn()
      .mockResolvedValueOnce({ data: null, error: { message: "already registered" } })
      .mockResolvedValueOnce({ data: { user: { id: "user-2" } }, error: null });

    const mockEq = vi.fn().mockResolvedValue({ error: null });
    const mockUpdate = vi.fn().mockReturnValue({ eq: mockEq });
    const mockFrom = vi.fn(() => ({ update: mockUpdate }));

    vi.mocked(createServiceClient).mockReturnValue({
      auth: { admin: { createUser: mockCreateUser } },
      from: mockFrom,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    } as any);

    const rows: ImportRow[] = [
      { name: "Alice", email: "alice@example.com", role: "member", status: "active" },
      { name: "Bob", email: "bob@example.com", role: "member", status: "active" },
    ];

    const result = await bulkCreateUsers(rows);

    if (!("error" in result)) {
      expect(result.created).toBe(1);
      expect(result.failed).toBe(1);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toContain("alice@example.com");
    }
  });
});

describe("sendWelcomeBroadcast", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("creates audience, adds contacts, and sends broadcast", async () => {
    const mockAuth = {
      auth: {
        getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } } }),
      },
    };
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);

    vi.mocked(createAudienceWithContacts).mockResolvedValue({ audienceId: "aud_123" });
    vi.mocked(createAndSendBroadcast).mockResolvedValue({ broadcastId: "bc_123" });

    const rows: ImportRow[] = [
      { name: "Alice Smith", email: "alice@example.com", role: "member", status: "active" },
      { name: "Bob Jones", email: "bob@example.com", role: "member", status: "active" },
    ];

    const result = await sendWelcomeBroadcast(rows);

    expect(result).toEqual({ success: true, broadcastId: "bc_123" });
    expect(createAudienceWithContacts).toHaveBeenCalledWith(expect.stringContaining("Bulk Import"), [
      { email: "alice@example.com", firstName: "Alice" },
      { email: "bob@example.com", firstName: "Bob" },
    ]);
    expect(createAndSendBroadcast).toHaveBeenCalledWith({
      audienceId: "aud_123",
      subject: "Welcome to the New Waffles & House Portal",
      html: expect.any(String),
    });
  });

  it("returns error when not authenticated", async () => {
    const mockAuth = { auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null } }) } };
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);

    const result = await sendWelcomeBroadcast([]);
    expect(result).toEqual({ error: "Not authenticated" });
  });
});
