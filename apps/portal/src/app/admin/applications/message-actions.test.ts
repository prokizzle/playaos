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

// The shared writer the action delegates to (playa-0i3qp.11.79).
const { mockSendForOrg, mockActivityForOrg, mockInvalidateDetail } = vi.hoisted(() => ({
  mockSendForOrg: vi.fn(),
  mockActivityForOrg: vi.fn(),
  mockInvalidateDetail: vi.fn(),
}));
vi.mock("@playa-os/portal-data/applications/messaging", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@playa-os/portal-data/applications/messaging")>();
  return {
    ...actual,
    sendApplicationMessageForOrg: (input: unknown) => mockSendForOrg(input),
    getApplicationActivityForOrg: (orgId: string, applicationId: string) => mockActivityForOrg(orgId, applicationId),
  };
});
vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { adminApplicationDetail: (id: string) => mockInvalidateDetail(id) },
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

import { ApplicationMessagingError } from "@playa-os/portal-data/applications/messaging";
import { EventReadOnlyError } from "@playa-os/portal-infra/errors/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";

import { getApplicationActivity, sendApplicationMessage } from "./message-actions";

describe("sendApplicationMessage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSendForOrg.mockReset();
    mockSendForOrg.mockResolvedValue({ success: true });
  });

  it("sends through the shared writer with the admin's org and profile, then refreshes the detail page", async () => {
    const result = await sendApplicationMessage("app-123", "  Welcome  ", "  See you on playa  ");

    expect(result).toEqual({ success: true });
    expect(mockSendForOrg).toHaveBeenCalledWith({
      orgId: "org-1",
      applicationId: "app-123",
      actorProfileId: "admin-user",
      subject: "Welcome",
      body: "See you on playa",
    });
    expect(mockInvalidateDetail).toHaveBeenCalledWith("app-123");
  });

  it("returns the read-only refusal when the application's event is archived", async () => {
    mockSendForOrg.mockRejectedValue(new EventReadOnlyError("event-2025"));

    const result = await sendApplicationMessage("app-123", "Subject", "Body");

    expect(result).toEqual({ error: EventReadOnlyError.MESSAGE, code: "EVENT_READ_ONLY" });
    expect(mockInvalidateDetail).not.toHaveBeenCalled();
  });

  it.each([
    ["not_found", "Application not found"],
    ["validation", "Applicant email not found"],
    ["unavailable", "Application reply domain is not configured"],
  ] as const)("passes the writer's %s message to the composer", async (code, message) => {
    mockSendForOrg.mockRejectedValue(new ApplicationMessagingError(code, message));

    expect(await sendApplicationMessage("app-123", "Subject", "Body")).toEqual({ error: message });
  });

  it("rejects a blank subject or message without calling the writer", async () => {
    expect(await sendApplicationMessage("app-123", "   ", "Body")).toEqual({ error: "Subject is required" });
    expect(await sendApplicationMessage("app-123", "Subject", "")).toEqual({ error: "Message is required" });
    expect(await sendApplicationMessage("app-123", "x".repeat(501), "Body")).toEqual({ error: "Subject is too long" });
    expect(mockSendForOrg).not.toHaveBeenCalled();
  });

  it("logs an unexpected failure and returns a generic message", async () => {
    const failure = new Error("connection reset");
    mockSendForOrg.mockRejectedValue(failure);

    const result = await sendApplicationMessage("app-123", "Subject", "Body");

    expect(result).toEqual({ error: "The message could not be sent. Try again." });
    expect(logError).toHaveBeenCalledWith(failure, {
      action: "sendApplicationMessage",
      extra: { orgId: "org-1", applicationId: "app-123" },
    });
  });
});

describe("getApplicationActivity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockActivityForOrg.mockReset();
  });

  it("reads the admin's org through the shared reader and keeps the feed's field names", async () => {
    mockActivityForOrg.mockResolvedValue([
      {
        id: "msg-1",
        type: "message",
        timestamp: "2024-01-15T11:00:00Z",
        direction: "inbound",
        subject: "Re: Welcome",
        body: "Thanks!",
        fromEmail: "applicant@example.com",
        actorName: "applicant@example.com",
      },
      { id: "audit-1", type: "audit", timestamp: "2024-01-15T10:00:00Z", action: "approved", actorName: "System" },
    ]);

    const result = await getApplicationActivity("app-123");

    expect(mockActivityForOrg).toHaveBeenCalledWith("org-1", "app-123");
    expect(result.loadError).toBe(false);
    expect(result.items).toEqual([
      {
        id: "msg-1",
        type: "message",
        timestamp: "2024-01-15T11:00:00Z",
        direction: "inbound",
        subject: "Re: Welcome",
        body: "Thanks!",
        from_email: "applicant@example.com",
        actor_name: "applicant@example.com",
      },
      {
        id: "audit-1",
        type: "audit",
        timestamp: "2024-01-15T10:00:00Z",
        action: "approved",
        from_email: undefined,
        actor_name: "System",
      },
    ]);
  });

  it("returns an empty feed for an application outside the org, without logging", async () => {
    mockActivityForOrg.mockRejectedValue(new ApplicationMessagingError("not_found", "Application not found"));

    expect(await getApplicationActivity("app-123")).toEqual({ items: [], loadError: false });
    expect(logError).not.toHaveBeenCalled();
  });

  it("logs a read failure and reports it, so the feed does not claim there is no activity", async () => {
    const failure = new Error("connection reset");
    mockActivityForOrg.mockRejectedValue(failure);

    expect(await getApplicationActivity("app-123")).toEqual({ items: [], loadError: true });
    expect(logError).toHaveBeenCalledWith(failure, {
      action: "getApplicationActivity",
      extra: { orgId: "org-1", applicationId: "app-123" },
    });
  });
});
