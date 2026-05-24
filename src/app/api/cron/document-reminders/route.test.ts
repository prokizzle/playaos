import { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

const mockSendEmail = vi.fn().mockResolvedValue({ success: true });

const mockDb = {
  query: {
    documents: { findMany: vi.fn().mockResolvedValue([]) },
    profiles: { findMany: vi.fn().mockResolvedValue([]) },
    documentSignatures: { findMany: vi.fn().mockResolvedValue([]) },
    documentReminders: { findMany: vi.fn().mockResolvedValue([]) },
  },
  insert: vi.fn().mockReturnThis(),
  values: vi.fn().mockResolvedValue(undefined),
};

vi.mock("@/lib/drizzle", () => ({ db: mockDb }));
vi.mock("@/lib/email/client", () => ({ sendEmail: mockSendEmail }));
vi.mock("@/app/api/cron/guard", () => ({ skipCronEmailsInPreview: vi.fn().mockReturnValue(null) }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn(), logInfo: vi.fn(), logWarning: vi.fn() }));
vi.mock("@/lib/app-url", () => ({ getAppUrl: vi.fn().mockReturnValue("https://app.playaos.app") }));
vi.mock("@/lib/email/templates/document-reminder", () => ({
  DocumentReminderEmail: vi.fn().mockReturnValue(null),
}));

const TEST_CRON_SECRET = "test-cron-secret";

function makeRequest(secret = TEST_CRON_SECRET): NextRequest {
  return new NextRequest("http://localhost/api/cron/document-reminders", {
    method: "POST",
    headers: { authorization: `Bearer ${secret}` },
  });
}

const FUTURE_DEADLINE = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString().split("T")[0];

const mockDocument = {
  id: "doc-1",
  name: "Liability Waiver",
  orgId: "org-1",
  isActive: true,
  documentType: "required",
  deadline: FUTURE_DEADLINE,
  organization: { id: "org-1", slug: "test-camp" },
};

const mockProfile = {
  id: "profile-1",
  email: "member@example.com",
  firstName: "Alice",
};

describe("POST /api/cron/document-reminders", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("CRON_SECRET", TEST_CRON_SECRET);
    mockDb.query.documents.findMany.mockResolvedValue([]);
    mockDb.query.profiles.findMany.mockResolvedValue([]);
    mockDb.query.documentSignatures.findMany.mockResolvedValue([]);
    mockDb.query.documentReminders.findMany.mockResolvedValue([]);
    mockSendEmail.mockResolvedValue({ success: true });
  });

  it("returns 401 when CRON_SECRET is missing from request", async () => {
    const { POST } = await import("./route");
    const response = await POST(makeRequest("wrong-secret"));
    expect(response.status).toBe(401);
  });

  it("returns success with no pending documents", async () => {
    const { POST } = await import("./route");
    const response = await POST(makeRequest());
    const data = await response.json();
    expect(data.success).toBe(true);
    expect(data.sent).toBe(0);
  });

  it("sends email to unsigned member when document has an upcoming deadline", async () => {
    mockDb.query.documents.findMany.mockResolvedValue([mockDocument]);
    mockDb.query.profiles.findMany.mockResolvedValue([mockProfile]);
    // No existing signatures or reminders
    mockDb.query.documentSignatures.findMany.mockResolvedValue([]);
    mockDb.query.documentReminders.findMany.mockResolvedValue([]);

    const { POST } = await import("./route");
    const response = await POST(makeRequest());
    const data = await response.json();

    expect(data.success).toBe(true);
    expect(data.sent).toBe(1);
    expect(mockSendEmail).toHaveBeenCalledOnce();
    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: mockProfile.email,
        emailType: "document_reminder",
        orgId: mockDocument.orgId,
      }),
    );
  });

  it("skips sending email when reminder was already sent for this type", async () => {
    mockDb.query.documents.findMany.mockResolvedValue([mockDocument]);
    mockDb.query.profiles.findMany.mockResolvedValue([mockProfile]);
    // No signature, but reminder already recorded
    mockDb.query.documentSignatures.findMany.mockResolvedValue([]);
    mockDb.query.documentReminders.findMany.mockResolvedValue([{ userId: mockProfile.id }]);

    const { POST } = await import("./route");
    const response = await POST(makeRequest());
    const data = await response.json();

    expect(data.success).toBe(true);
    expect(data.sent).toBe(0);
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("skips sending email when member has already signed the document", async () => {
    mockDb.query.documents.findMany.mockResolvedValue([mockDocument]);
    mockDb.query.profiles.findMany.mockResolvedValue([mockProfile]);
    // Already signed
    mockDb.query.documentSignatures.findMany.mockResolvedValue([{ userId: mockProfile.id }]);
    mockDb.query.documentReminders.findMany.mockResolvedValue([]);

    const { POST } = await import("./route");
    const response = await POST(makeRequest());
    const data = await response.json();

    expect(data.success).toBe(true);
    expect(data.sent).toBe(0);
    expect(mockSendEmail).not.toHaveBeenCalled();
  });
});
