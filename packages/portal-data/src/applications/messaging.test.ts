import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  application: vi.fn(),
  profile: vi.fn(),
  select: vi.fn(),
  insert: vi.fn(),
  values: vi.fn(),
  send: vi.fn(),
  log: vi.fn(),
  domain: vi.fn(),
  eventWritable: vi.fn(),
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: { applications: { findFirst: mocks.application }, profiles: { findFirst: mocks.profile } },
    select: mocks.select,
    insert: mocks.insert,
  },
}));
vi.mock("../email/reply-routing", () => ({
  getOrgApplicationReplyAddress: async (_orgId: string, id: string) =>
    mocks.domain() ? `reply-${id}@${mocks.domain()}` : null,
}));
vi.mock("../org/event-writable", () => ({ assertEventWritable: mocks.eventWritable }));
vi.mock("../contracts/emails", () => ({ getDefaultEmailFrom: () => "camp@example.com" }));
vi.mock("../email/client", () => ({ sendEmail: mocks.send }));
vi.mock("../email/email-content", () => ({ fetchEmailBaseContent: vi.fn().mockResolvedValue({}) }));
vi.mock("../email/templates/application-message", () => ({ ApplicationMessage: vi.fn(() => null) }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: mocks.log }));
vi.mock("drizzle-orm", async (importOriginal) => ({
  ...(await importOriginal<typeof import("drizzle-orm")>()),
  eq: (column: unknown, value: unknown) => ({ column, value }),
  and: (...conditions: unknown[]) => ({ conditions }),
}));

import { applicationAuditLogs, applicationMessages, applications, profiles } from "@playa-os/db/schema";

import { getApplicationActivityForOrg, sendApplicationMessageForOrg } from "./messaging";

const input = { orgId: "org-a", applicationId: "app-a", actorProfileId: "admin-a", subject: "Hello", body: "Welcome" };
beforeEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
  mocks.application.mockResolvedValue({ id: "app-a", userId: "member-a" });
  mocks.profile.mockResolvedValue({ name: "Ada", email: "ada@example.com" });
  mocks.domain.mockReturnValue("inbound.example.com");
  mocks.send.mockResolvedValue({ success: true });
  mocks.insert.mockReturnValue({ values: mocks.values });
  mocks.values.mockResolvedValue(undefined);
});

describe("application messaging", () => {
  it("refuses an archived event's application before the send (playa-0i3qp.11.2.33)", async () => {
    const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors/errors");
    mocks.application.mockResolvedValue({ id: "app-a", userId: "member-a", eventId: "event-a" });
    mocks.eventWritable.mockRejectedValueOnce(new EventReadOnlyError("event-a"));

    await expect(sendApplicationMessageForOrg(input)).rejects.toBeInstanceOf(EventReadOnlyError);
    expect(mocks.eventWritable).toHaveBeenCalledWith(expect.anything(), "org-a", "event-a");
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
  });
  it("scopes applicant lookup and sends a threaded org email before storing message and audit", async () => {
    await expect(sendApplicationMessageForOrg(input)).resolves.toEqual({ success: true });
    expect(mocks.application).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          conditions: [
            { column: applications.id, value: "app-a" },
            { column: applications.orgId, value: "org-a" },
          ],
        },
      }),
    );
    expect(mocks.profile).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          conditions: [
            { column: profiles.id, value: "member-a" },
            { column: profiles.orgId, value: "org-a" },
          ],
        },
      }),
    );
    expect(mocks.send).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: "org-a",
        memberId: "member-a",
        to: "ada@example.com",
        emailType: "application_message",
        replyTo: "reply-app-a@inbound.example.com",
      }),
    );
    expect(mocks.insert).toHaveBeenNthCalledWith(1, applicationMessages);
    expect(mocks.insert).toHaveBeenNthCalledWith(2, applicationAuditLogs);
    expect(mocks.values).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ orgId: "org-a", senderUserId: "admin-a", body: "Welcome" }),
    );
    expect(mocks.values).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ orgId: "org-a", actorUserId: "admin-a", action: "message_sent" }),
    );
  });

  it("does not send or record activity for a missing scoped application", async () => {
    mocks.application.mockResolvedValue(null);
    await expect(sendApplicationMessageForOrg(input)).rejects.toThrow("Application not found");
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("requires recipient and configured reply domain", async () => {
    mocks.profile.mockResolvedValue({ email: null });
    await expect(sendApplicationMessageForOrg(input)).rejects.toThrow("Applicant email not found");
    mocks.profile.mockResolvedValue({ email: "ada@example.com" });
    mocks.domain.mockReturnValue("");
    await expect(sendApplicationMessageForOrg(input)).rejects.toThrow("reply domain is not configured");
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("does not record a sent message when delivery is refused", async () => {
    mocks.send.mockResolvedValue({ success: false, error: "Recipient address is suppressed" });
    await expect(sendApplicationMessageForOrg(input)).rejects.toThrow("Recipient address is suppressed");
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("reports post-send persistence failures and still attempts both records without inviting resend", async () => {
    mocks.values.mockRejectedValue(new Error("Database unavailable"));
    await expect(sendApplicationMessageForOrg(input)).resolves.toEqual({ success: true });
    expect(mocks.send).toHaveBeenCalledTimes(1);
    expect(mocks.values).toHaveBeenCalledTimes(2);
    expect(mocks.log).toHaveBeenCalledTimes(2);
  });
});

describe("application activity", () => {
  it("combines incoming/outgoing messages and audit entries newest first with actor fallbacks", async () => {
    const auditWhere = vi.fn(() => ({
      orderBy: vi.fn().mockResolvedValue([
        {
          id: "audit",
          actorUserId: null,
          action: "approved",
          details: { before: "pending" },
          createdAt: "2026-01-01T00:00:00Z",
        },
      ]),
    }));
    const messageWhere = vi.fn(() => ({
      orderBy: vi.fn().mockResolvedValue([
        {
          id: "message",
          senderUserId: "admin-a",
          direction: "outbound",
          subject: "Hi",
          body: "Hello",
          fromEmail: "sender@example.com",
          sentAt: "2026-01-02T00:00:00Z",
        },
        {
          id: "reply",
          senderUserId: null,
          direction: "inbound",
          subject: "Re: Hi",
          body: "Thanks",
          fromEmail: "ada@example.com",
          sentAt: "2026-01-03T00:00:00Z",
        },
      ]),
    }));
    const actorsWhere = vi.fn().mockResolvedValue([{ id: "admin-a", name: "Admin Ada" }]);
    for (const where of [auditWhere, messageWhere, actorsWhere])
      mocks.select.mockReturnValueOnce({ from: vi.fn(() => ({ where })) });
    const result = await getApplicationActivityForOrg("org-a", "app-a");
    expect(result.map((item) => [item.id, item.actorName])).toEqual([
      ["reply", "ada@example.com"],
      ["message", "Admin Ada"],
      ["audit", "System"],
    ]);
    expect(auditWhere).toHaveBeenCalledWith({
      conditions: [
        { column: applicationAuditLogs.applicationId, value: "app-a" },
        { column: applicationAuditLogs.orgId, value: "org-a" },
      ],
    });
    expect(messageWhere).toHaveBeenCalledWith({
      conditions: [
        { column: applicationMessages.applicationId, value: "app-a" },
        { column: applicationMessages.orgId, value: "org-a" },
      ],
    });
    expect(actorsWhere).toHaveBeenCalledWith(
      expect.objectContaining({ conditions: expect.arrayContaining([{ column: profiles.orgId, value: "org-a" }]) }),
    );
  });
});
