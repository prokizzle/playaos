import { PostgrestError } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(),
  createServiceClient: vi.fn(),
}));

// Keep the existing legacy query/sanitization coverage behind the new request seam.
// Request credential handling itself is covered by playaos/request.test.ts.
vi.mock("@/lib/playaos/request", () => ({
  requirePlayaosAdmin: async () => {
    const { requireAuth } = await import("@/lib/errors/helpers");
    const { requireAdminProfile } = await import("@/lib/queries/profiles");
    const { createServiceClient } = await import("@/lib/supabase/server");
    const { buildInvitationsDomain } = await import("@/lib/playaos/domains/invitations");
    const user = await requireAuth();
    await requireAdminProfile(createServiceClient(), user.id);
    return { invitations: buildInvitationsDomain(vi.fn(), "legacy") };
  },
}));

vi.mock("@/lib/cache", () => ({
  invalidate: { adminProfiles: vi.fn() },
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
}));

vi.mock("@/lib/email/client", () => ({
  sendEmail: vi.fn().mockResolvedValue({ success: true }),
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

vi.mock("@/lib/queries/camp-years", () => ({
  upsertCampYear: vi.fn().mockResolvedValue({ error: null }),
}));

import type { ImportRow } from "@/lib/csv/parse";
import { sendEmail } from "@/lib/email/client";
import { isOk } from "@/lib/errors/result";
import { upsertCampYear } from "@/lib/queries/camp-years";
import { createClient, createServiceClient } from "@/lib/supabase/server";

import {
  bulkCreateUsers,
  type CreatedImportRow,
  getUninvitedCount,
  getUninvitedMembers,
  sendInviteBroadcast,
  sendInviteToMember,
  sendWelcomeEmails,
  validateImportEmails,
} from "./import-actions";

/** Resolved value for {@link requireAdminProfile} via {@link getProfileById}. */
const ADMIN_PROFILE_RESPONSE = { data: { id: "admin-1", role: "admin", status: "active" }, error: null };

// Helper: builds a thenable chain where every method returns itself,
// and awaiting the chain (or calling .single()) resolves with `resolveWith`.
// biome-ignore lint/suspicious/noExplicitAny: test helper
function makeChain(resolveWith: any) {
  // biome-ignore lint/suspicious/noExplicitAny: test helper
  const chain: any = {};
  for (const m of ["select", "is", "in", "not", "neq", "like", "order", "eq", "update"]) {
    chain[m] = vi.fn().mockReturnValue(chain);
  }
  chain.single = vi.fn().mockResolvedValue(resolveWith);
  // Thenable mock: Supabase client chains are awaitable; Biome disallows `.then` on plain objects.
  // biome-ignore lint/suspicious/noThenProperty: test helper implements PromiseLike for await chain
  chain.then = (resolve: (v: unknown) => unknown, reject?: (v: unknown) => unknown) =>
    Promise.resolve(resolveWith).then(resolve, reject);
  return chain;
}

function mockFromAdminThenUpdate(mockUpdate: ReturnType<typeof vi.fn>) {
  let n = 0;
  return vi.fn().mockImplementation(() => {
    n++;
    if (n === 1) return makeChain(ADMIN_PROFILE_RESPONSE);
    return { update: mockUpdate };
  });
}

describe("validateImportEmails", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns empty duplicates when no emails exist in DB", async () => {
    const mockAuth = { auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } } }) } };
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);

    let fromCallCount = 0;
    const mockIn = vi.fn().mockResolvedValue({ data: [], error: null });
    const mockSelect = vi.fn(() => ({ in: mockIn }));
    const mockFrom = vi.fn().mockImplementation(() => {
      fromCallCount++;
      if (fromCallCount === 1) return makeChain(ADMIN_PROFILE_RESPONSE);
      return { select: mockSelect };
    });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createServiceClient).mockReturnValue({ from: mockFrom } as any);

    const result = await validateImportEmails(["alice@example.com", "bob@example.com"]);

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.data.duplicates).toEqual([]);
    }
    expect(mockIn).toHaveBeenCalledWith("email", ["alice@example.com", "bob@example.com"]);
  });

  it("returns duplicates when emails already exist", async () => {
    const mockAuth = { auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } } }) } };
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);

    let fromCallCount = 0;
    const mockIn = vi.fn().mockResolvedValue({
      data: [{ email: "alice@example.com" }],
      error: null,
    });
    const mockSelect = vi.fn(() => ({ in: mockIn }));
    const mockFrom = vi.fn().mockImplementation(() => {
      fromCallCount++;
      if (fromCallCount === 1) return makeChain(ADMIN_PROFILE_RESPONSE);
      return { select: mockSelect };
    });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createServiceClient).mockReturnValue({ from: mockFrom } as any);

    const result = await validateImportEmails(["alice@example.com", "bob@example.com"]);

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.data.duplicates).toEqual(["alice@example.com"]);
    }
  });

  it("returns error when not authenticated", async () => {
    const mockAuth = { auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null } }) } };
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);

    const result = await validateImportEmails(["alice@example.com"]);

    expect(result).toMatchObject({ success: false, error: "Not authenticated", code: "AUTH_REQUIRED" });
  });

  it("returns empty duplicates immediately when input list is empty", async () => {
    const mockAuth = { auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } } }) } };
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);
    const mockFrom = vi.fn().mockReturnValue(makeChain(ADMIN_PROFILE_RESPONSE));
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createServiceClient).mockReturnValue({ from: mockFrom } as any);

    const result = await validateImportEmails([]);

    expect(result).toEqual({ success: true, data: { duplicates: [] } });
  });

  it("returns database errors from duplicate email lookup", async () => {
    const mockAuth = { auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } } }) } };
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);

    let fromCallCount = 0;
    const mockFrom = vi.fn().mockImplementation(() => {
      fromCallCount++;
      if (fromCallCount === 1) return makeChain(ADMIN_PROFILE_RESPONSE);
      return {
        select: vi.fn(() => ({
          in: vi.fn().mockResolvedValue({ data: null, error: { message: "duplicate lookup failed" } }),
        })),
      };
    });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createServiceClient).mockReturnValue({ from: mockFrom } as any);

    const result = await validateImportEmails(["alice@example.com"]);

    expect(result).toMatchObject({ success: false, error: "duplicate lookup failed", code: "DATABASE" });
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
    const mockFrom = mockFromAdminThenUpdate(mockUpdate);

    vi.mocked(createServiceClient).mockReturnValue({
      auth: { admin: { createUser: mockCreateUser } },
      from: mockFrom,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    } as any);

    const rows: ImportRow[] = [
      {
        first_name: "Alice",
        last_name: "Smith",
        name: "Alice Smith",
        email: "alice@example.com",
        role: "member",
        status: "active",
      },
    ];

    const result = await bulkCreateUsers(rows);

    expect(result).toEqual({
      success: true,
      data: {
        created: 1,
        failed: 0,
        errors: [],
        createdRows: [{ row: rows[0], userId: "new-user-1" }],
      },
    });
    expect(mockCreateUser).toHaveBeenCalledWith({
      email: "alice@example.com",
      email_confirm: true,
      user_metadata: { first_name: "Alice", last_name: "Smith", name: "Alice Smith" },
    });
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        first_name: "Alice",
        last_name: "Smith",
        role: "member",
        status: "active",
      }),
    );
  });

  it("upserts camp year when attending_this_year is defined", async () => {
    const mockAuth = {
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } } }) },
    };
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);

    const mockCreateUser = vi.fn().mockResolvedValue({ data: { user: { id: "new-user-1" } }, error: null });
    const mockEq = vi.fn().mockResolvedValue({ error: null });
    const mockUpdate = vi.fn().mockReturnValue({ eq: mockEq });
    const mockFrom = mockFromAdminThenUpdate(mockUpdate);
    vi.mocked(createServiceClient).mockReturnValue({
      auth: { admin: { createUser: mockCreateUser } },
      from: mockFrom,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    } as any);

    const rows: ImportRow[] = [
      {
        first_name: "Alice",
        last_name: "Smith",
        name: "Alice Smith",
        email: "alice@example.com",
        role: "member",
        status: "active",
        attending_this_year: true,
      },
    ];

    await bulkCreateUsers(rows);

    expect(upsertCampYear).toHaveBeenCalledWith(expect.anything(), "new-user-1", new Date().getFullYear(), {
      attendance_response: "attending",
    });
  });

  it("upserts not_attending when attending_this_year is false", async () => {
    const mockAuth = {
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } } }) },
    };
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);

    const mockCreateUser = vi.fn().mockResolvedValue({ data: { user: { id: "new-user-2" } }, error: null });
    const mockEq = vi.fn().mockResolvedValue({ error: null });
    const mockUpdate = vi.fn().mockReturnValue({ eq: mockEq });
    const mockFrom = mockFromAdminThenUpdate(mockUpdate);
    vi.mocked(createServiceClient).mockReturnValue({
      auth: { admin: { createUser: mockCreateUser } },
      from: mockFrom,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    } as any);

    const rows: ImportRow[] = [
      {
        first_name: "Bob",
        last_name: "Jones",
        name: "Bob Jones",
        email: "bob@example.com",
        role: "member",
        status: "active",
        attending_this_year: false,
      },
    ];

    await bulkCreateUsers(rows);

    expect(upsertCampYear).toHaveBeenCalledWith(expect.anything(), "new-user-2", new Date().getFullYear(), {
      attendance_response: "not_attending",
    });
  });

  it("skips camp year upsert when attending_this_year is undefined", async () => {
    const mockAuth = {
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } } }) },
    };
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);

    const mockCreateUser = vi.fn().mockResolvedValue({ data: { user: { id: "new-user-3" } }, error: null });
    const mockEq = vi.fn().mockResolvedValue({ error: null });
    const mockUpdate = vi.fn().mockReturnValue({ eq: mockEq });
    const mockFrom = mockFromAdminThenUpdate(mockUpdate);
    vi.mocked(createServiceClient).mockReturnValue({
      auth: { admin: { createUser: mockCreateUser } },
      from: mockFrom,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    } as any);

    const rows: ImportRow[] = [
      {
        first_name: "Carol",
        last_name: "White",
        name: "Carol White",
        email: "carol@example.com",
        role: "member",
        status: "active",
      },
    ];

    await bulkCreateUsers(rows);

    expect(upsertCampYear).not.toHaveBeenCalled();
  });

  it("rolls back auth user when profile update fails", async () => {
    const mockAuth = {
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } } }) },
    };
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);

    const mockDeleteUser = vi.fn().mockResolvedValue({ error: null });
    const mockCreateUser = vi.fn().mockResolvedValue({ data: { user: { id: "new-user-1" } }, error: null });
    const mockEq = vi.fn().mockResolvedValue({ error: { message: "column 'name' can only be updated to DEFAULT" } });
    const mockUpdate = vi.fn().mockReturnValue({ eq: mockEq });
    const mockFrom = mockFromAdminThenUpdate(mockUpdate);

    vi.mocked(createServiceClient).mockReturnValue({
      auth: { admin: { createUser: mockCreateUser, deleteUser: mockDeleteUser } },
      from: mockFrom,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    } as any);

    const rows: ImportRow[] = [
      {
        first_name: "Alice",
        last_name: "Smith",
        name: "Alice Smith",
        email: "alice@example.com",
        role: "member",
        status: "active",
      },
    ];

    const result = await bulkCreateUsers(rows);

    expect(mockDeleteUser).toHaveBeenCalledWith("new-user-1");
    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.data.created).toBe(0);
      expect(result.data.failed).toBe(1);
      expect(result.data.errors[0]).toContain("alice@example.com");
      expect(result.data.createdRows).toHaveLength(0);
    }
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
    const mockFrom = mockFromAdminThenUpdate(mockUpdate);

    vi.mocked(createServiceClient).mockReturnValue({
      auth: { admin: { createUser: mockCreateUser } },
      from: mockFrom,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    } as any);

    const rows: ImportRow[] = [
      {
        first_name: "Alice",
        last_name: "",
        name: "Alice",
        email: "alice@example.com",
        role: "member",
        status: "active",
      },
      { first_name: "Bob", last_name: "", name: "Bob", email: "bob@example.com", role: "member", status: "active" },
    ];

    const result = await bulkCreateUsers(rows);

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.data.created).toBe(1);
      expect(result.data.failed).toBe(1);
      expect(result.data.errors).toHaveLength(1);
      expect(result.data.errors[0]).toContain("alice@example.com");
      expect(result.data.createdRows).toHaveLength(1);
      expect(result.data.createdRows[0].row.email).toBe("bob@example.com");
      expect(result.data.createdRows[0].userId).toBe("user-2");
    }
  });

  it("records unknown auth creation failures when Supabase returns no user and no error", async () => {
    const mockAuth = {
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } } }) },
    };
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);

    const mockCreateUser = vi.fn().mockResolvedValue({ data: {}, error: null });
    const mockFrom = vi.fn().mockReturnValue(makeChain(ADMIN_PROFILE_RESPONSE));
    vi.mocked(createServiceClient).mockReturnValue({
      auth: { admin: { createUser: mockCreateUser } },
      from: mockFrom,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    } as any);

    const rows: ImportRow[] = [
      {
        first_name: "No",
        last_name: "User",
        name: "No User",
        email: "nouser@example.com",
        role: "member",
        status: "active",
      },
    ];

    const result = await bulkCreateUsers(rows);

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.data.failed).toBe(1);
      expect(result.data.errors).toEqual(["nouser@example.com: unknown error"]);
    }
  });

  it("rolls back auth user when camp year upsert fails", async () => {
    const mockAuth = {
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } } }) },
    };
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);

    const mockCreateUser = vi.fn().mockResolvedValue({ data: { user: { id: "new-user-4" } }, error: null });
    const mockDeleteUser = vi.fn().mockResolvedValue({ error: { message: "rollback delete failed" } });
    const mockEq = vi.fn().mockResolvedValue({ error: null });
    const mockUpdate = vi.fn().mockReturnValue({ eq: mockEq });
    const mockFrom = mockFromAdminThenUpdate(mockUpdate);
    vi.mocked(upsertCampYear).mockResolvedValueOnce({
      success: false,
      data: null,
      count: null,
      status: 500,
      statusText: "Internal Server Error",
      error: new PostgrestError({ message: "camp year failed", details: "", hint: "", code: "" }),
    });
    vi.mocked(createServiceClient).mockReturnValue({
      auth: { admin: { createUser: mockCreateUser, deleteUser: mockDeleteUser } },
      from: mockFrom,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    } as any);

    const rows: ImportRow[] = [
      {
        first_name: "Camp",
        last_name: "Failure",
        name: "Camp Failure",
        email: "camp@example.com",
        role: "member",
        status: "active",
        attending_this_year: true,
      },
    ];

    const result = await bulkCreateUsers(rows);

    expect(mockDeleteUser).toHaveBeenCalledWith("new-user-4");
    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.data.created).toBe(0);
      expect(result.data.failed).toBe(1);
      expect(result.data.errors[0]).toContain("created but failed to record attendance (camp year failed)");
    }
  });
});

describe("sendWelcomeEmails", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const makeCreatedRows = (rows: ImportRow[]): CreatedImportRow[] =>
    rows.map((row, i) => ({ row, userId: `user-${i + 1}` }));

  it("sends individual emails to each row", async () => {
    const mockAuth = {
      auth: {
        getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } } }),
      },
    };
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);
    vi.mocked(sendEmail).mockResolvedValue({ success: true });
    vi.mocked(createServiceClient).mockReturnValue({
      from: vi.fn().mockReturnValue(makeChain(ADMIN_PROFILE_RESPONSE)),
    } as unknown as ReturnType<typeof createServiceClient>);

    const rows: ImportRow[] = [
      {
        first_name: "Alice",
        last_name: "Smith",
        name: "Alice Smith",
        email: "alice@example.com",
        role: "member",
        status: "active",
      },
      {
        first_name: "Bob",
        last_name: "Jones",
        name: "Bob Jones",
        email: "bob@example.com",
        role: "member",
        status: "active",
      },
    ];

    const result = await sendWelcomeEmails(makeCreatedRows(rows));

    expect(result).toEqual({ success: true, data: { sent: 2, failed: 0 } });
    expect(sendEmail).toHaveBeenCalledTimes(2);
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: "alice@example.com", memberId: "user-1" }));
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: "bob@example.com", memberId: "user-2" }));
  });

  it("counts partial failures and continues sending", async () => {
    const mockAuth = {
      auth: {
        getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } } }),
      },
    };
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);
    vi.mocked(sendEmail).mockResolvedValueOnce({ success: true }).mockResolvedValueOnce({ success: false });
    vi.mocked(createServiceClient).mockReturnValue({
      from: vi.fn().mockReturnValue(makeChain(ADMIN_PROFILE_RESPONSE)),
    } as unknown as ReturnType<typeof createServiceClient>);

    const rows: ImportRow[] = [
      {
        first_name: "Alice",
        last_name: "Smith",
        name: "Alice Smith",
        email: "alice@example.com",
        role: "member",
        status: "active",
      },
      {
        first_name: "Bob",
        last_name: "Jones",
        name: "Bob Jones",
        email: "bob@example.com",
        role: "member",
        status: "active",
      },
    ];

    const result = await sendWelcomeEmails(makeCreatedRows(rows));

    expect(result).toEqual({ success: true, data: { sent: 1, failed: 1 } });
    expect(sendEmail).toHaveBeenCalledTimes(2);
  });

  it("returns error when not authenticated", async () => {
    const mockAuth = { auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null } }) } };
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);

    const result = await sendWelcomeEmails([]);
    expect(result).toMatchObject({ success: false, error: "Not authenticated", code: "AUTH_REQUIRED" });
  });
});

describe("getUninvitedMembers - email sanitization via sanitizeInviteListEmail", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("filters out members with invalid emails (multiple @, no dot in domain, null)", async () => {
    const mockAuth = { auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } } }) } };
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);

    let fromCallCount = 0;
    const mockFrom = vi.fn().mockImplementation(() => {
      fromCallCount++;
      if (fromCallCount === 1) {
        return makeChain({ data: { role: "admin" }, error: null });
      }
      return makeChain({
        data: [
          { id: "u1", email: "valid@example.com", name: "Alice", first_name: "Alice", last_name: null },
          { id: "u2", email: "double@@example.com", name: "Bob", first_name: "Bob", last_name: null },
          { id: "u3", email: "nodot@nodomain", name: "Carol", first_name: "Carol", last_name: null },
          { id: "u4", email: null, name: "Dave", first_name: "Dave", last_name: null },
          { id: "u5", email: "", name: "Eve", first_name: "Eve", last_name: null },
        ],
        error: null,
      });
    });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createServiceClient).mockReturnValue({ from: mockFrom } as any);

    const result = await getUninvitedMembers();

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.data).toHaveLength(1);
      expect(result.data[0]).toEqual({ id: "u1", name: "Alice", email: "valid@example.com" });
    }
  });

  it("normalizes Unicode (NFKC) so confusable @ characters become a valid email", async () => {
    const mockAuth = { auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } } }) } };
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);

    let fromCallCount = 0;
    const mockFrom = vi.fn().mockImplementation(() => {
      fromCallCount++;
      if (fromCallCount === 1) {
        return makeChain({ data: { role: "admin" }, error: null });
      }
      return makeChain({
        data: [
          {
            id: "u1",
            // U+FF20 FULLWIDTH COMMERCIAL AT — NFKC maps to U+0040
            email: "user\uFF20example.com",
            name: "Pat",
            first_name: "Pat",
            last_name: null,
          },
        ],
        error: null,
      });
    });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createServiceClient).mockReturnValue({ from: mockFrom } as any);

    const result = await getUninvitedMembers();

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.data).toHaveLength(1);
      expect(result.data[0].email).toBe("user@example.com");
    }
  });

  it("strips control characters and rejects email that becomes invalid after stripping", async () => {
    const mockAuth = { auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } } }) } };
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);

    let fromCallCount = 0;
    const mockFrom = vi.fn().mockImplementation(() => {
      fromCallCount++;
      if (fromCallCount === 1) {
        return makeChain({ data: { role: "admin" }, error: null });
      }
      return makeChain({
        data: [
          // Control chars in local part → stripped → "@example.com" → no local part → invalid
          { id: "u1", email: "\x01\x02@example.com", name: "Alice", first_name: "Alice", last_name: null },
          // Control chars but email still valid after stripping
          { id: "u2", email: "us\x01er@example.com", name: "Bob", first_name: "Bob", last_name: null },
        ],
        error: null,
      });
    });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createServiceClient).mockReturnValue({ from: mockFrom } as any);

    const result = await getUninvitedMembers();

    // u1 becomes "@example.com" after stripping → no local part → filtered out
    // u2 becomes "user@example.com" after stripping → valid → included
    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.data).toHaveLength(1);
      expect(result.data[0].id).toBe("u2");
      expect(result.data[0].email).toBe("user@example.com");
    }
  });

  it("returns empty array when caller is not admin", async () => {
    const mockAuth = { auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "member-1" } } }) } };
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);

    const mockFrom = vi.fn().mockReturnValue(makeChain({ data: { role: "member" }, error: null }));
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createServiceClient).mockReturnValue({ from: mockFrom } as any);

    const result = await getUninvitedMembers();

    expect(result).toMatchObject({ success: false, error: "Admin access required", code: "FORBIDDEN" });
  });

  it("returns database errors from the uninvited member query", async () => {
    const mockAuth = { auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } } }) } };
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);

    let fromCallCount = 0;
    const mockFrom = vi.fn().mockImplementation(() => {
      fromCallCount++;
      if (fromCallCount === 1) return makeChain({ data: { role: "admin" }, error: null });
      return makeChain({ data: null, error: { message: "uninvited query failed" } });
    });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createServiceClient).mockReturnValue({ from: mockFrom } as any);

    const result = await getUninvitedMembers();

    expect(result).toMatchObject({ success: false, error: "uninvited query failed", code: "DATABASE" });
  });
});

describe("getUninvitedMembers - name sanitization via sanitizeInviteListName", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function makeAuthAndFrom(profileRows: object[]) {
    const mockAuth = { auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } } }) } };
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);

    let fromCallCount = 0;
    const mockFrom = vi.fn().mockImplementation(() => {
      fromCallCount++;
      if (fromCallCount === 1) return makeChain({ data: { role: "admin" }, error: null });
      return makeChain({ data: profileRows, error: null });
    });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createServiceClient).mockReturnValue({ from: mockFrom } as any);
  }

  it("uses first_name + last_name when both are present", async () => {
    makeAuthAndFrom([
      { id: "u1", email: "alice@example.com", name: "Alice Smith", first_name: "Alice", last_name: "Smith" },
    ]);
    const result = await getUninvitedMembers();
    expect(isOk(result)).toBe(true);
    if (isOk(result)) expect(result.data[0].name).toBe("Alice Smith");
  });

  it("falls back to name column when first_name and last_name are absent", async () => {
    makeAuthAndFrom([{ id: "u1", email: "alice@example.com", name: "Alice", first_name: null, last_name: null }]);
    const result = await getUninvitedMembers();
    expect(isOk(result)).toBe(true);
    if (isOk(result)) expect(result.data[0].name).toBe("Alice");
  });

  it("returns 'Unknown' when all name fields are empty", async () => {
    makeAuthAndFrom([{ id: "u1", email: "alice@example.com", name: "", first_name: null, last_name: null }]);
    const result = await getUninvitedMembers();
    expect(isOk(result)).toBe(true);
    if (isOk(result)) expect(result.data[0].name).toBe("Unknown");
  });

  it("applies NFKC normalization — fullwidth characters are normalized", async () => {
    // U+FF21..U+FF3A are fullwidth Latin letters; NFKC maps them to ASCII
    makeAuthAndFrom([{ id: "u1", email: "alice@example.com", name: "\uFF21lice", first_name: null, last_name: null }]);
    const result = await getUninvitedMembers();
    expect(isOk(result)).toBe(true);
    if (isOk(result)) expect(result.data[0].name).toBe("Alice");
  });

  it("strips control characters from names", async () => {
    makeAuthAndFrom([{ id: "u1", email: "alice@example.com", name: "Ali\x01ce", first_name: null, last_name: null }]);
    const result = await getUninvitedMembers();
    expect(isOk(result)).toBe(true);
    if (isOk(result)) expect(result.data[0].name).toBe("Alice");
  });

  it("strips DEL (0x7F) characters from names", async () => {
    makeAuthAndFrom([{ id: "u1", email: "alice@example.com", name: "Ali\x7Fce", first_name: null, last_name: null }]);
    const result = await getUninvitedMembers();
    expect(isOk(result)).toBe(true);
    if (isOk(result)) expect(result.data[0].name).toBe("Alice");
  });

  it("strips replacement characters from names", async () => {
    makeAuthAndFrom([{ id: "u1", email: "alice@example.com", name: "Ali\uFFFDce", first_name: null, last_name: null }]);
    const result = await getUninvitedMembers();
    expect(isOk(result)).toBe(true);
    if (isOk(result)) expect(result.data[0].name).toBe("Alice");
  });

  it("removes angle-bracket injection characters", async () => {
    makeAuthAndFrom([
      { id: "u1", email: "alice@example.com", name: "<script>Alice</script>", first_name: null, last_name: null },
    ]);
    const result = await getUninvitedMembers();
    expect(isOk(result)).toBe(true);
    if (isOk(result)) expect(result.data[0].name).toBe("scriptAlice/script");
  });

  it("collapses multiple spaces into one", async () => {
    makeAuthAndFrom([
      { id: "u1", email: "alice@example.com", name: "Alice  Smith", first_name: null, last_name: null },
    ]);
    const result = await getUninvitedMembers();
    expect(isOk(result)).toBe(true);
    if (isOk(result)) expect(result.data[0].name).toBe("Alice Smith");
  });

  it("truncates names longer than 200 characters", async () => {
    const longName = "A".repeat(210);
    makeAuthAndFrom([{ id: "u1", email: "alice@example.com", name: longName, first_name: null, last_name: null }]);
    const result = await getUninvitedMembers();
    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.data[0].name).toHaveLength(200);
      expect(result.data[0].name.endsWith("...")).toBe(true);
    }
  });
});

describe("sendInviteBroadcast - skipped counter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns database errors from the member query", async () => {
    const mockAuth = { auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } } }) } };
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);

    let fromCallCount = 0;
    const mockFrom = vi.fn().mockImplementation(() => {
      fromCallCount++;
      if (fromCallCount === 1) return makeChain({ data: { role: "admin" }, error: null });
      return makeChain({ data: null, error: { message: "member query failed" } });
    });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createServiceClient).mockReturnValue({ from: mockFrom } as any);

    const result = await sendInviteBroadcast();

    expect(result).toMatchObject({ success: false, error: "member query failed", code: "DATABASE" });
  });

  it("returns zero counts when there are no members to invite", async () => {
    const mockAuth = { auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } } }) } };
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);

    let fromCallCount = 0;
    const mockFrom = vi.fn().mockImplementation(() => {
      fromCallCount++;
      if (fromCallCount === 1) return makeChain({ data: { role: "admin" }, error: null });
      return makeChain({ data: [], error: null });
    });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createServiceClient).mockReturnValue({ from: mockFrom } as any);

    const result = await sendInviteBroadcast();

    expect(result).toEqual({ success: true, data: { sent: 0, failed: 0, skipped: 0 } });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("counts claim failures, already-claimed rows, successful sends, and rollback failures", async () => {
    const mockAuth = { auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } } }) } };
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);
    vi.mocked(sendEmail)
      .mockResolvedValueOnce({ success: true })
      .mockResolvedValueOnce({ success: false, error: "smtp down" });

    const members = [
      { id: "claim-error", email: "claim@example.com", name: "Claim Error", first_name: "Claim", last_name: null },
      { id: "already-claimed", email: "skip@example.com", name: "Skip Me", first_name: "", last_name: null },
      { id: "sent", email: "sent@example.com", name: "Sent Member", first_name: "  Sent  ", last_name: null },
      { id: "send-failed", email: "fail@example.com", name: null, first_name: "", last_name: null },
    ];

    let fromCallCount = 0;
    const mockFrom = vi.fn().mockImplementation(() => {
      fromCallCount++;
      if (fromCallCount === 1) return makeChain({ data: { role: "admin" }, error: null });
      if (fromCallCount === 2) return makeChain({ data: members, error: null });
      if (fromCallCount === 3) return makeChain({ data: null, error: { message: "claim failed" } });
      if (fromCallCount === 4) return makeChain({ data: [], error: null });
      if (fromCallCount === 5) return makeChain({ data: [{ id: "sent" }], error: null });
      if (fromCallCount === 6) return makeChain({ data: [{ id: "send-failed" }], error: null });
      return makeChain({ error: { message: "rollback failed" } });
    });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createServiceClient).mockReturnValue({ from: mockFrom } as any);

    const result = await sendInviteBroadcast();

    expect(result).toEqual({ success: true, data: { sent: 1, failed: 2, skipped: 1 } });
    expect(sendEmail).toHaveBeenCalledTimes(2);
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: "sent@example.com" }));
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: "fail@example.com" }));
  });

  it("increments skipped for each member with an invalid email", async () => {
    const mockAuth = { auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } } }) } };
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);

    let fromCallCount = 0;
    const mockFrom = vi.fn().mockImplementation(() => {
      fromCallCount++;
      if (fromCallCount === 1) {
        return makeChain({ data: { role: "admin" }, error: null });
      }
      return makeChain({
        data: [
          { id: "u1", email: "no-at-sign", name: "Alice", first_name: "Alice", last_name: null },
          { id: "u2", email: "double@@example.com", name: "Bob", first_name: "Bob", last_name: null },
          { id: "u3", email: null, name: "Carol", first_name: "Carol", last_name: null },
        ],
        error: null,
      });
    });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createServiceClient).mockReturnValue({ from: mockFrom } as any);

    const result = await sendInviteBroadcast();

    expect(result).toEqual({ success: true, data: { sent: 0, failed: 0, skipped: 3 } });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("returns error when not authenticated", async () => {
    const mockAuth = { auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null } }) } };
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);

    const result = await sendInviteBroadcast();

    expect(result).toMatchObject({ success: false, error: "Not authenticated", code: "AUTH_REQUIRED" });
  });

  it("returns error when caller is not admin", async () => {
    const mockAuth = { auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "member-1" } } }) } };
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);

    const mockFrom = vi.fn().mockReturnValue(makeChain({ data: { role: "member" }, error: null }));
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createServiceClient).mockReturnValue({ from: mockFrom } as any);

    const result = await sendInviteBroadcast();

    expect(result).toMatchObject({ success: false, error: "Admin access required", code: "FORBIDDEN" });
  });
});

describe("sendInviteToMember", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function mockAuthenticatedInviteProfileSequence(...responses: unknown[]) {
    const mockAuth = { auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } } }) } };
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);

    let fromCallCount = 0;
    const mockFrom = vi.fn().mockImplementation(() => {
      const response = responses[fromCallCount] ?? { data: null, error: null };
      fromCallCount++;
      return makeChain(response);
    });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createServiceClient).mockReturnValue({ from: mockFrom } as any);
    return mockFrom;
  }

  it("returns not found for missing profiles reported by PostgREST", async () => {
    mockAuthenticatedInviteProfileSequence(
      { data: { role: "admin" }, error: null },
      { data: null, error: { code: "PGRST116", message: "No rows" } },
    );

    const result = await sendInviteToMember("member-1");

    expect(result).toMatchObject({ success: false, error: "Profile not found: member-1", code: "NOT_FOUND" });
  });

  it("returns database errors from the profile lookup", async () => {
    mockAuthenticatedInviteProfileSequence(
      { data: { role: "admin" }, error: null },
      { data: null, error: { code: "PGRST500", message: "profile lookup failed" } },
    );

    const result = await sendInviteToMember("member-1");

    expect(result).toMatchObject({ success: false, error: "profile lookup failed", code: "DATABASE" });
  });

  it("returns not found when the profile row is null without an error", async () => {
    mockAuthenticatedInviteProfileSequence({ data: { role: "admin" }, error: null }, { data: null, error: null });

    const result = await sendInviteToMember("member-1");

    expect(result).toMatchObject({ success: false, error: "Profile not found: member-1", code: "NOT_FOUND" });
  });

  it("rejects profiles that are not invite eligible", async () => {
    mockAuthenticatedInviteProfileSequence(
      { data: { role: "admin" }, error: null },
      {
        data: {
          id: "member-1",
          name: "Applicant",
          email: "applicant@example.com",
          invited_at: null,
          first_name: "Applicant",
          status: "applicant",
        },
        error: null,
      },
    );

    const result = await sendInviteToMember("member-1");

    expect(result).toMatchObject({ success: false, error: "Member is not eligible for invites", code: "CONFLICT" });
  });

  it("rejects profiles that were already invited", async () => {
    mockAuthenticatedInviteProfileSequence(
      { data: { role: "admin" }, error: null },
      {
        data: {
          id: "member-1",
          name: "Member",
          email: "member@example.com",
          invited_at: "2026-04-27T00:00:00.000Z",
          first_name: "Member",
          status: "active",
        },
        error: null,
      },
    );

    const result = await sendInviteToMember("member-1");

    expect(result).toMatchObject({ success: false, error: "Member has already been invited", code: "CONFLICT" });
  });

  it("rejects invalid invite emails", async () => {
    mockAuthenticatedInviteProfileSequence(
      { data: { role: "admin" }, error: null },
      {
        data: {
          id: "member-1",
          name: "Member",
          email: "missing-at-sign",
          invited_at: null,
          first_name: "Member",
          status: "registered",
        },
        error: null,
      },
    );

    const result = await sendInviteToMember("member-1");

    expect(result).toMatchObject({ success: false, error: "Invalid or missing email address", code: "VALIDATION" });
  });

  it("returns database errors from the invited_at claim update", async () => {
    mockAuthenticatedInviteProfileSequence(
      { data: { role: "admin" }, error: null },
      {
        data: {
          id: "member-1",
          name: "Member",
          email: "member@example.com",
          invited_at: null,
          first_name: "Member",
          status: "active",
        },
        error: null,
      },
      { data: null, error: { message: "claim update failed" } },
    );

    const result = await sendInviteToMember("member-1");

    expect(result).toMatchObject({ success: false, error: "claim update failed", code: "DATABASE" });
  });

  it("returns conflict when the invited_at claim update affects no rows", async () => {
    mockAuthenticatedInviteProfileSequence(
      { data: { role: "admin" }, error: null },
      {
        data: {
          id: "member-1",
          name: "Member",
          email: "member@example.com",
          invited_at: null,
          first_name: "Member",
          status: "active",
        },
        error: null,
      },
      { data: [], error: null },
    );

    const result = await sendInviteToMember("member-1");

    expect(result).toMatchObject({ success: false, error: "Member has already been invited", code: "CONFLICT" });
  });

  it("sends an invite and uses first_name when available", async () => {
    vi.mocked(sendEmail).mockResolvedValue({ success: true });
    mockAuthenticatedInviteProfileSequence(
      { data: { role: "admin" }, error: null },
      {
        data: {
          id: "member-1",
          name: "Fallback Name",
          email: "member@example.com",
          invited_at: null,
          first_name: "  Taylor  ",
          status: "active",
        },
        error: null,
      },
      { data: [{ id: "member-1" }], error: null },
    );

    const result = await sendInviteToMember("member-1");

    expect(result).toEqual({ success: true, data: undefined });
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "member@example.com",
        memberId: "member-1",
        emailType: "bulk_import_welcome",
      }),
    );
  });

  it("rolls back invited_at and returns email errors", async () => {
    vi.mocked(sendEmail).mockResolvedValue({ success: false, error: "email failed" });
    mockAuthenticatedInviteProfileSequence(
      { data: { role: "admin" }, error: null },
      {
        data: {
          id: "member-1",
          name: "Fallback Name",
          email: "member@example.com",
          invited_at: null,
          first_name: "",
          status: "active",
        },
        error: null,
      },
      { data: [{ id: "member-1" }], error: null },
      { error: { message: "rollback failed" } },
    );

    const result = await sendInviteToMember("member-1");

    expect(result).toMatchObject({ success: false, error: "email failed", code: "UNKNOWN" });
  });

  it("falls back to Member when no first or profile name is available", async () => {
    vi.mocked(sendEmail).mockResolvedValue({ success: true });
    mockAuthenticatedInviteProfileSequence(
      { data: { role: "admin" }, error: null },
      {
        data: {
          id: "member-1",
          name: null,
          email: "member@example.com",
          invited_at: null,
          first_name: "",
          status: "active",
        },
        error: null,
      },
      { data: [{ id: "member-1" }], error: null },
    );

    const result = await sendInviteToMember("member-1");

    expect(result).toEqual({ success: true, data: undefined });
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: "member@example.com" }));
  });
});

describe("getUninvitedCount", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns exact count when query succeeds", async () => {
    const mockAuth = { auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } } }) } };
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);

    let fromCallCount = 0;
    const mockFrom = vi.fn().mockImplementation(() => {
      fromCallCount++;
      if (fromCallCount === 1) return makeChain({ data: { role: "admin" }, error: null });
      return makeChain({ count: 7, error: null });
    });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createServiceClient).mockReturnValue({ from: mockFrom } as any);

    const result = await getUninvitedCount();
    expect(result).toEqual({ success: true, data: 7 });
  });

  it("returns 0 when count is null", async () => {
    const mockAuth = { auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } } }) } };
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);

    let fromCallCount = 0;
    const mockFrom = vi.fn().mockImplementation(() => {
      fromCallCount++;
      if (fromCallCount === 1) return makeChain({ data: { role: "admin" }, error: null });
      return makeChain({ count: null, error: null });
    });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createServiceClient).mockReturnValue({ from: mockFrom } as any);

    const result = await getUninvitedCount();
    expect(result).toEqual({ success: true, data: 0 });
  });

  it("returns database errors from the count query", async () => {
    const mockAuth = { auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } } }) } };
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);

    let fromCallCount = 0;
    const mockFrom = vi.fn().mockImplementation(() => {
      fromCallCount++;
      if (fromCallCount === 1) return makeChain({ data: { role: "admin" }, error: null });
      return makeChain({ count: null, error: { message: "count failed" } });
    });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    vi.mocked(createServiceClient).mockReturnValue({ from: mockFrom } as any);

    const result = await getUninvitedCount();

    expect(result).toMatchObject({ success: false, error: "count failed", code: "DATABASE" });
  });
});
