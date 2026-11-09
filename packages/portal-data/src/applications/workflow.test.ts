import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rows: [] as unknown[][],
  updates: vi.fn(),
  inserts: vi.fn(),
  filters: vi.fn(),
  email: vi.fn(),
  transition: vi.fn(),
  org: vi.fn(),
  interviewer: vi.fn(),
  profile: vi.fn(),
  openTransactions: 0,
  sendOpenTransactions: [] as number[],
  bookingUrl: vi.fn(),
}));
vi.mock("./invitation-booking", () => ({
  getInvitationBookingUrl: async () => {
    mocks.bookingUrl(mocks.openTransactions);
    return "https://camp.test/schedule/token";
  },
}));
vi.mock("./delivery-receipt", () => ({
  invitationOperationKey: () => "operation",
  getInvitationDeliverySelection: async () => undefined,
  DeliveryRecoveryRequired: class extends Error {},
  DeliveryNotSent: class extends Error {},
  deliverInvitationOnce: async (input: { send: () => Promise<{ success: boolean; error?: string }> }) => {
    mocks.sendOpenTransactions.push(mocks.openTransactions);
    const result = await input.send();
    if (!result.success) throw new Error(result.error);
  },
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: { organizations: { findFirst: mocks.org }, profiles: { findFirst: mocks.profile } },
    transaction: async (work: (tx: unknown) => unknown) => {
      mocks.openTransactions++;
      try {
        return await work({
          select: () => {
            const result = Promise.resolve(mocks.rows.shift() ?? []);
            const chain = Object.assign(result, {
              from: () => chain,
              where: (filter: unknown) => {
                mocks.filters(filter);
                return chain;
              },
              for: () => chain,
              innerJoin: () => chain,
              orderBy: () => chain,
              limit: () => chain,
            });
            return chain;
          },
          update: (table: unknown) => ({
            set: (fields: unknown) => {
              mocks.updates(table, fields);
              return {
                where: (filter: unknown) => {
                  mocks.filters(filter);
                  return Promise.resolve();
                },
              };
            },
          }),
          insert: () => ({ values: mocks.inserts }),
          query: { interviewers: { findFirst: mocks.interviewer } },
        });
      } finally {
        mocks.openTransactions--;
      }
    },
  },
}));
vi.mock("../notifications/push", () => ({ sendPush: vi.fn().mockResolvedValue(undefined) }));
vi.mock("../crowded/sync", () => ({ syncMembersToContacts: vi.fn() }));
vi.mock("../email/email-content", async () => ({
  ...(await vi.importActual<typeof import("../email/email-content")>("../email/email-content")),
  getEmailSendProps: vi.fn().mockResolvedValue({ subject: "Camp update", templateContent: null, baseContent: null }),
}));
vi.mock("../email/client", () => ({ sendEmail: mocks.email }));
vi.mock("./transition", () => ({ transitionApplicationForOrg: mocks.transition }));

import { applications, interviewBookings, profiles } from "@playa-os/db/schema";

import { getEmailSendProps } from "../email/email-content";
import { sendPush } from "../notifications/push";
import { runApplicationWorkflow } from "./workflow";

const app = { id: "app", userId: "applicant", status: "pending", assignedInterviewerId: "interviewer", orgId: "org" };
const applicant = { id: "applicant", name: "Applicant", email: "applicant@example.test", status: "pending" };
const base = { orgId: "org", applicationId: "app", actorProfileId: "admin" };
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getEmailSendProps).mockResolvedValue({ subject: "Camp update", templateContent: null, baseContent: null });
  vi.mocked(sendPush).mockResolvedValue(undefined);
  mocks.rows = [[app], [applicant]];
  mocks.openTransactions = 0;
  mocks.sendOpenTransactions = [];
  mocks.org.mockResolvedValue({
    name: "Camp",
    slug: "camp",
    customDomain: "camp.example.test",
    customDomainVerifiedAt: "2026-01-01",
  });
  mocks.interviewer.mockResolvedValue({ userId: "interviewer", schedulingType: "manual" });
  mocks.email.mockResolvedValue({ success: true });
});

describe("admin application workflow", () => {
  it("rejects foreign applications before mutation", async () => {
    mocks.rows = [[]];
    await expect(
      runApplicationWorkflow({ ...base, operation: { action: "red_flag", flag: "Concern" } }),
    ).rejects.toMatchObject({ code: "not_found" });
    expect(mocks.updates).not.toHaveBeenCalled();
    const query = new PgDialect().sqlToQuery(mocks.filters.mock.calls[0][0]);
    expect(query.params).toEqual(["app", "org"]);
  });
  it("appends red flags atomically and records the actor", async () => {
    await runApplicationWorkflow({ ...base, operation: { action: "red_flag", flag: "Concern" } });
    const update = mocks.updates.mock.calls.find(([table]) => table === applications)?.[1];
    const query = new PgDialect().sqlToQuery(update.interviewRedFlags);
    expect(query.sql).toContain("coalesce");
    expect(query.params.join()).toContain('"logged_by":"admin"');
    expect(mocks.inserts).toHaveBeenCalledWith(
      expect.objectContaining({ action: "red_flag_added", actorUserId: "admin", orgId: "org" }),
    );
  });
  it("rejects a foreign referrer and does not update either record", async () => {
    mocks.rows.push([]);
    await expect(
      runApplicationWorkflow({ ...base, operation: { action: "referrer", referrerUserId: "foreign" } }),
    ).rejects.toMatchObject({ code: "validation" });
    expect(mocks.updates).not.toHaveBeenCalled();
  });
  it("rejects self-referrals", async () => {
    await expect(
      runApplicationWorkflow({ ...base, operation: { action: "referrer", referrerUserId: "applicant" } }),
    ).rejects.toMatchObject({ code: "validation" });
    expect(mocks.updates).not.toHaveBeenCalled();
  });
  it("clears application and profile referral in the same transaction", async () => {
    await runApplicationWorkflow({ ...base, operation: { action: "referrer", referrerUserId: null } });
    expect(mocks.updates).toHaveBeenCalledWith(profiles, { referredByUserId: null });
    expect(mocks.updates).toHaveBeenCalledWith(applications, { referredByUserId: null });
    const audit = mocks.inserts.mock.calls.map((call) => call[0]).find((row) => row && "action" in row);
    expect(audit).toMatchObject({ action: "referrer_updated", details: { referrer_user_id: null } });
  });
  it("preserves legacy interviewer note fields", async () => {
    mocks.rows.push([{ name: "Camp Admin" }]);
    await runApplicationWorkflow({ ...base, operation: { action: "interview_note", note: "Good chat" } });
    const update = mocks.updates.mock.calls.find(([table]) => table === applications)?.[1];
    const query = new PgDialect().sqlToQuery(update.interviewerNotes);
    expect(query.params.join()).toContain('"interviewer":"Camp Admin"');
    expect(query.params.join()).toContain('"note":"Good chat"');
  });
  it("does not advance invite status on failed delivery", async () => {
    mocks.rows.push([{ id: "interviewer" }]);
    mocks.email.mockResolvedValue({ success: false, error: "Provider unavailable" });
    await expect(runApplicationWorkflow({ ...base, operation: { action: "invite" } })).rejects.toThrow(
      "Provider unavailable",
    );
    expect(mocks.updates).not.toHaveBeenCalled();
    expect(mocks.inserts).not.toHaveBeenCalled();
  });
  it("sends the invite before changing statuses", async () => {
    // Phase 1 reads app, applicant, interviewer; the record phase re-reads app and applicant.
    mocks.rows.push([{ id: "interviewer" }], [app], [applicant]);
    await runApplicationWorkflow({ ...base, operation: { action: "invite" } });
    expect(mocks.email.mock.invocationCallOrder[0]).toBeLessThan(mocks.updates.mock.invocationCallOrder[0]);
    expect(mocks.updates).toHaveBeenCalledWith(profiles, { status: "invite_sent" });
    expect(mocks.inserts).toHaveBeenCalledWith(
      expect.objectContaining({ action: "interview_invite_sent", actorUserId: "admin", orgId: "org" }),
    );
  });
  it("does not hold the application row lock across the provider or booking-token calls", async () => {
    mocks.interviewer.mockResolvedValue({ userId: "interviewer", schedulingType: "booking" });
    mocks.rows.push([{ id: "interviewer" }], [app], [applicant]);
    await runApplicationWorkflow({ ...base, operation: { action: "invite" } });
    expect(mocks.sendOpenTransactions).toEqual([0]);
    expect(mocks.bookingUrl).toHaveBeenCalledWith(0);
  });
  it("records nothing twice when a concurrent request already recorded the invitation", async () => {
    mocks.rows.push(
      [{ id: "interviewer" }],
      [{ ...app, status: "invite_sent" }],
      [{ ...applicant, status: "invite_sent" }],
    );
    await runApplicationWorkflow({ ...base, operation: { action: "invite" } });
    expect(mocks.updates).not.toHaveBeenCalled();
    expect(mocks.inserts).not.toHaveBeenCalled();
  });
  it("reports a conflict when the application moved while the invitation was in flight", async () => {
    mocks.rows.push([{ id: "interviewer" }], [{ ...app, status: "rejected" }], [{ ...applicant, status: "rejected" }]);
    await expect(runApplicationWorkflow({ ...base, operation: { action: "invite" } })).rejects.toMatchObject({
      code: "conflict",
    });
    expect(mocks.updates).not.toHaveBeenCalled();
  });
  it("failed re-invitation preserves booking and interviewer", async () => {
    mocks.rows = [
      [{ ...app, status: "interview_scheduled" }],
      [{ ...applicant, status: "interview_scheduled" }],
      [{ id: "new" }],
      [{ id: "booking" }],
    ];
    mocks.email.mockResolvedValue({ success: false, error: "Failed send" });
    await expect(
      runApplicationWorkflow({ ...base, operation: { action: "assign_interviewer", interviewerId: "new" } }),
    ).rejects.toThrow("Failed send");
    expect(mocks.updates).not.toHaveBeenCalled();
  });
  it("unbooked reassignment leaves statuses unchanged", async () => {
    mocks.rows.push([{ id: "new" }], []);
    await runApplicationWorkflow({ ...base, operation: { action: "assign_interviewer", interviewerId: "new" } });
    expect(mocks.updates).toHaveBeenCalledWith(applications, { assignedInterviewerId: "new" });
    expect(mocks.updates.mock.calls.some(([table]) => table === profiles || table === interviewBookings)).toBe(false);
  });
  it("manual scheduling validates the transition and mirrors profile state", async () => {
    mocks.rows = [[{ ...app, status: "invite_sent" }], [{ ...applicant, status: "invite_sent" }]];
    await runApplicationWorkflow({
      ...base,
      operation: { action: "schedule_manual", scheduledAt: "2027-05-01T15:00:00Z" },
    });
    expect(mocks.updates).toHaveBeenCalledWith(profiles, { status: "interview_scheduled" });
    expect(mocks.updates).toHaveBeenCalledWith(applications, {
      status: "interview_scheduled",
      interviewScheduledAt: "2027-05-01T15:00:00.000Z",
    });
  });
  it("passes explicit activation to the canonical transition", async () => {
    mocks.transition.mockResolvedValue({
      ok: true,
      value: { userId: "applicant", profileEmail: null, profileName: "Applicant" },
    });
    await runApplicationWorkflow({
      ...base,
      operation: { action: "transition", to: "approved", activateMemberOnApproval: true },
    });
    expect(mocks.transition).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: "org",
        applicationId: "app",
        actorProfileId: "admin",
        activateMemberOnApproval: true,
        notify: false,
      }),
    );
  });
  it("reports an archived event's transition as event_read_only and sends nothing", async () => {
    // Arrange
    mocks.transition.mockResolvedValue({
      ok: false,
      code: "event_read_only",
      error: "This event is archived and read-only",
    });

    // Act
    const run = runApplicationWorkflow({ ...base, operation: { action: "transition", to: "approved" } });

    // Assert
    await expect(run).rejects.toMatchObject({
      code: "event_read_only",
      message: "This event is archived and read-only",
    });
    expect(mocks.email).not.toHaveBeenCalled();
    expect(sendPush).not.toHaveBeenCalled();
  });
});
