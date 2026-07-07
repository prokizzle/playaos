import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock next/cache
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  unstable_cache: <T extends (...args: unknown[]) => unknown>(fn: T) => fn,
}));

// Mock logger
vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
}));

// Mock email client
const mockSendEmail = vi.fn();
vi.mock("@playa-os/portal-data/email/client", () => ({
  sendEmail: (options: unknown) => mockSendEmail(options),
}));

// Mock auth context
vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "admin-user",
    userId: "admin-user",
    clerkUserId: "clerk-admin",
    clerkOrgId: "clerk-org-1",
    role: "admin",
    email: "admin@test.com",
  }),
  requireAdminContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "admin-user",
    userId: "admin-user",
    clerkUserId: "clerk-admin",
    clerkOrgId: "clerk-org-1",
    role: "admin",
    email: "admin@test.com",
  }),
}));

// Drizzle mock helpers
const _mockSelectChain = vi.fn();
const mockFindFirst = vi.fn();

// select() chain: .from().where().orderBy() → resolves with array
// Also supports .from().where() as terminal (profiles query)
function makeSelectChain(result: unknown[] = []) {
  // biome-ignore lint/suspicious/noExplicitAny: mock chain builder
  const chain: Record<string, any> = {};
  const resolved = Promise.resolve(result);
  chain.from = vi.fn(() => chain);
  chain.where = vi.fn(() => chain);
  chain.orderBy = vi.fn(() => resolved);
  chain.leftJoin = vi.fn(() => chain);
  chain.inArray = vi.fn(() => chain);
  // Make chain itself awaitable (for queries ending with .where())
  // biome-ignore lint/suspicious/noThenProperty: Drizzle mock chain must be thenable
  chain.then = (resolve: (val: unknown) => unknown, reject: (err: unknown) => unknown) =>
    resolved.then(resolve, reject);
  return chain;
}

const selectResults: unknown[][] = [];

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      applications: {
        findFirst: (...args: unknown[]) => mockFindFirst(...args),
      },
      profiles: {
        findFirst: (...args: unknown[]) => mockFindFirst(...args),
      },
    },
    select: vi.fn(() => {
      const result = selectResults.shift() ?? [];
      return makeSelectChain(result);
    }),
    insert: () => ({
      values: vi.fn().mockResolvedValue(undefined),
    }),
  },
}));

// Mock data
const mockApplication = {
  id: "app-123",
  userId: "user-123",
};

const mockProfile = { name: "Test Applicant", email: "applicant@example.com" };

const mockAuditLogs = [
  {
    id: "audit-1",
    action: "approved",
    details: {},
    createdAt: "2024-01-15T10:00:00Z",
    actorUserId: "admin-1",
  },
];

const mockMessages = [
  {
    id: "msg-1",
    direction: "outbound",
    subject: "Welcome!",
    body: "Hello",
    fromEmail: "admin@example.com",
    sentAt: "2024-01-15T11:00:00Z",
    senderUserId: "admin-1",
  },
];

const mockProfileRows = [{ id: "admin-1", name: "Admin User" }];

import { getApplicationActivity, sendApplicationMessage } from "./message-actions";

describe("sendApplicationMessage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    selectResults.length = 0;
    mockSendEmail.mockResolvedValue({ success: true, id: "resend-123" });
  });

  it("returns error when application not found", async () => {
    mockFindFirst.mockResolvedValueOnce(null); // application not found

    const result = await sendApplicationMessage("app-123", "Subj", "Body");

    expect(result).toEqual({ error: "Application not found" });
  });

  it("returns error when application has no profile email", async () => {
    mockFindFirst
      .mockResolvedValueOnce(mockApplication) // application found
      .mockResolvedValueOnce({ name: "A", email: null }); // profile with no email

    const result = await sendApplicationMessage("app-123", "Subj", "Body");

    expect(result).toEqual({ error: "Applicant email not found" });
  });

  it("returns error when profile is not found at all", async () => {
    mockFindFirst
      .mockResolvedValueOnce(mockApplication) // application found
      .mockResolvedValueOnce(null); // profile not found

    const result = await sendApplicationMessage("app-123", "Subj", "Body");

    expect(result).toEqual({ error: "Applicant email not found" });
  });

  it("returns third-party service error for valid application with email", async () => {
    mockFindFirst
      .mockResolvedValueOnce(mockApplication) // application found
      .mockResolvedValueOnce(mockProfile); // profile with email

    const result = await sendApplicationMessage("app-123", "Test Subject", "Test Body");

    expect(result).toEqual({ error: "Application messages are handled by a third-party service." });
    expect(mockSendEmail).not.toHaveBeenCalled();
  });
});

describe("getApplicationActivity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    selectResults.length = 0;
  });

  it("returns combined audit logs and messages sorted by timestamp", async () => {
    // First select: audit logs, second: messages, third: profile rows
    selectResults.push(mockAuditLogs, mockMessages, mockProfileRows);

    const result = await getApplicationActivity("app-123");

    expect(result).toHaveLength(2);
    // Messages come first (more recent 11:00)
    expect(result[0].type).toBe("message");
    expect(result[0].subject).toBe("Welcome!");
    // Audit logs come second (10:00)
    expect(result[1].type).toBe("audit");
    expect(result[1].action).toBe("approved");
  });

  it("resolves actor names from profiles", async () => {
    selectResults.push(mockAuditLogs, mockMessages, mockProfileRows);

    const result = await getApplicationActivity("app-123");

    expect(result[1].actor_name).toBe("Admin User");
  });

  it("reports audit fetch error to logger and continues with messages", async () => {
    const { logError } = await import("@playa-os/portal-infra/errors/logger");

    // Make audit logs select throw
    const { dbAdmin } = await import("@playa-os/db/client");
    vi.mocked(dbAdmin.select)
      .mockReturnValueOnce({
        from: vi.fn(() => ({
          where: vi.fn(() => ({
            orderBy: vi.fn(() => Promise.reject(new Error("Audit fetch failed"))),
          })),
        })),
      } as never)
      .mockReturnValueOnce(makeSelectChain(mockMessages) as never)
      .mockReturnValueOnce(makeSelectChain(mockProfileRows) as never);

    const result = await getApplicationActivity("app-123");

    expect(logError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ action: "getApplicationActivity" }),
    );
    expect(result.some((r) => r.type === "message")).toBe(true);
  });

  it("uses Unknown when audit log actorUserId is not in profiles", async () => {
    const unknownActorLog = [
      {
        id: "a1",
        action: "approved",
        details: {},
        createdAt: "2024-01-15T10:00:00Z",
        actorUserId: "unknown-actor",
      },
    ];
    selectResults.push(unknownActorLog, [], mockProfileRows);

    const result = await getApplicationActivity("app-123");

    expect(result).toHaveLength(1);
    expect(result[0].type).toBe("audit");
    expect(result[0].actor_name).toBe("Unknown");
  });

  it("uses fromEmail when message senderUserId is not in profiles", async () => {
    const unknownSenderMsg = [
      {
        id: "m1",
        direction: "outbound",
        subject: "Hi",
        body: "Body",
        fromEmail: "noreply@example.com",
        sentAt: "2024-01-15T11:00:00Z",
        senderUserId: "unknown-sender",
      },
    ];
    selectResults.push([], unknownSenderMsg, mockProfileRows);

    const result = await getApplicationActivity("app-123");

    expect(result).toHaveLength(1);
    expect(result[0].type).toBe("message");
    expect(result[0].actor_name).toBe("noreply@example.com");
  });

  it("reports message fetch error to logger and continues with audit logs", async () => {
    const { logError } = await import("@playa-os/portal-infra/errors/logger");
    const { dbAdmin } = await import("@playa-os/db/client");

    // First select succeeds (audit logs), second throws (messages)
    vi.mocked(dbAdmin.select)
      .mockReturnValueOnce(makeSelectChain(mockAuditLogs) as never)
      .mockReturnValueOnce({
        from: vi.fn(() => ({
          where: vi.fn(() => ({
            orderBy: vi.fn(() => Promise.reject(new Error("Message fetch failed"))),
          })),
        })),
      } as never)
      .mockReturnValueOnce(makeSelectChain(mockProfileRows) as never);

    const result = await getApplicationActivity("app-123");

    expect(logError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ action: "getApplicationActivity" }),
    );
    expect(result.some((r) => r.type === "audit")).toBe(true);
  });

  it("uses 'System' when audit log actorUserId is null", async () => {
    const nullActorLog = [
      {
        id: "a2",
        action: "auto_processed",
        details: {},
        createdAt: "2024-01-15T10:00:00Z",
        actorUserId: null,
      },
    ];
    selectResults.push(nullActorLog, []);

    const result = await getApplicationActivity("app-123");

    expect(result).toHaveLength(1);
    expect(result[0].actor_name).toBe("System");
  });

  it("uses fromEmail when message senderUserId is null", async () => {
    const nullSenderMsg = [
      {
        id: "m2",
        direction: "inbound",
        subject: "Reply",
        body: "Thanks",
        fromEmail: "user@example.com",
        sentAt: "2024-01-15T11:00:00Z",
        senderUserId: null,
      },
    ];
    selectResults.push([], nullSenderMsg);

    const result = await getApplicationActivity("app-123");

    expect(result).toHaveLength(1);
    expect(result[0].actor_name).toBe("user@example.com");
  });

  it("falls back to current timestamp when audit log createdAt is null", async () => {
    const nullTimestampLog = [
      {
        id: "a3",
        action: "created",
        details: {},
        createdAt: null,
        actorUserId: null,
      },
    ];
    selectResults.push(nullTimestampLog, []);

    const before = new Date().toISOString();
    const result = await getApplicationActivity("app-123");
    const after = new Date().toISOString();

    expect(result).toHaveLength(1);
    expect(result[0].timestamp >= before).toBe(true);
    expect(result[0].timestamp <= after).toBe(true);
  });

  it("falls back to current timestamp when message sentAt is null", async () => {
    const nullSentAtMsg = [
      {
        id: "m3",
        direction: "outbound",
        subject: "Test",
        body: "Body",
        fromEmail: "admin@example.com",
        sentAt: null,
        senderUserId: null,
      },
    ];
    selectResults.push([], nullSentAtMsg);

    const before = new Date().toISOString();
    const result = await getApplicationActivity("app-123");
    const after = new Date().toISOString();

    expect(result).toHaveLength(1);
    expect(result[0].timestamp >= before).toBe(true);
    expect(result[0].timestamp <= after).toBe(true);
  });

  it("skips profile fetch when no userIds are collected", async () => {
    const { dbAdmin } = await import("@playa-os/db/client");
    const nullActorLog = [
      {
        id: "a4",
        action: "system_event",
        details: {},
        createdAt: "2024-01-15T10:00:00Z",
        actorUserId: null,
      },
    ];
    const nullSenderMsg = [
      {
        id: "m4",
        direction: "inbound",
        subject: "Hi",
        body: "Body",
        fromEmail: "user@example.com",
        sentAt: "2024-01-15T11:00:00Z",
        senderUserId: null,
      },
    ];
    selectResults.push(nullActorLog, nullSenderMsg);

    vi.mocked(dbAdmin.select).mockClear();

    const result = await getApplicationActivity("app-123");

    // dbAdmin.select should be called exactly 2 times (audit + messages), NOT 3 (no profile fetch)
    expect(vi.mocked(dbAdmin.select)).toHaveBeenCalledTimes(2);
    expect(result).toHaveLength(2);
    expect(result[0].actor_name).toBe("user@example.com"); // message (more recent)
    expect(result[1].actor_name).toBe("System"); // audit log with null actorUserId
  });

  it("returns empty array when both audit logs and messages are empty", async () => {
    selectResults.push([], []);

    const result = await getApplicationActivity("app-123");

    expect(result).toEqual([]);
  });
});
