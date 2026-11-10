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
  lock: vi.fn(),
  writable: vi.fn(),
  receipt: vi.fn(),
}));
vi.mock("../org/event-writable", () => ({ assertEventWritable: mocks.writable }));
vi.mock("./invitation-booking", () => ({
  getInvitationBookingUrl: async () => {
    mocks.bookingUrl(mocks.openTransactions);
    return "https://camp.test/schedule/token";
  },
}));
vi.mock("./delivery-receipt", () => ({
  invitationOperationKey: () => "operation",
  getInvitationDeliverySelection: async () => mocks.receipt(),
  DeliveryRecoveryRequired: class extends Error {},
  DeliveryNotSent: class extends Error {},
  // Mirrors deliverInvitationOnce: an accepted operation returns without sending
  // (pinned against the real helper in delivery-receipt.test.ts).
  deliverInvitationOnce: async (input: { send: () => Promise<{ success: boolean; error?: string }> }) => {
    if ((await mocks.receipt())?.status === "accepted") return;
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
// The profile, application and event locks (profile-write-lock.ts) are covered by their own tests
// and the RLS run; here they report the fixture applicant as locked.
vi.mock("./profile-write-lock", () => ({
  lockApplicationWithApplicant: mocks.lock,
}));

import { applications, interviewBookings, profiles } from "@playa-os/db/schema";

import { getEmailSendProps } from "../email/email-content";
import { sendPush } from "../notifications/push";
import { runApplicationWorkflow } from "./workflow";

const app = { id: "app", userId: "applicant", status: "pending", assignedInterviewerId: "interviewer", orgId: "org" };
const applicant = { id: "applicant", name: "Applicant", email: "applicant@example.test", status: "pending" };
const base = { orgId: "org", applicationId: "app", actorProfileId: "admin" };
/** getEmailSendProps always resolves a base (the published one or the defaults), never null. */
const BASE_CONTENT = {
  logoImage: "",
  logoText: "Camp",
  footerText: "",
  footerUrl: "",
  footerUrlText: "",
  noreplyText: "",
  contactEmail: "camp@example.com",
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getEmailSendProps).mockResolvedValue({
    subject: "Camp update",
    templateContent: null,
    baseContent: BASE_CONTENT,
  });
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
  mocks.lock.mockImplementation(async (_tx: unknown, _orgId: string, _id: string, ids: (string | null)[]) => ({
    userId: "applicant",
    eventId: null,
    profiles: new Set(["applicant", ...ids.filter((id): id is string => id !== null)]),
  }));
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
  it("refuses any phase-1 operation on an archived event before a write or a send", async () => {
    // playa-0i3qp.11.2.33: phase 1 locks the profiles, the application and the event first.
    const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors/errors");
    mocks.lock.mockRejectedValueOnce(new EventReadOnlyError());

    await expect(
      runApplicationWorkflow({ ...base, operation: { action: "red_flag", flag: "Concern" } }),
    ).rejects.toMatchObject({ code: "event_read_only", message: EventReadOnlyError.MESSAGE });
    expect(mocks.lock).toHaveBeenCalledWith(expect.anything(), "org", "app", expect.any(Array), {
      eventWritable: true,
    });
    expect(mocks.updates).not.toHaveBeenCalled();
    expect(mocks.inserts).not.toHaveBeenCalled();
    expect(mocks.email).not.toHaveBeenCalled();
  });
  it("checks an invite's event after the lock, and refuses a fresh invite on an archived event", async () => {
    const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors/errors");
    mocks.lock.mockResolvedValueOnce({ userId: "applicant", eventId: "event-1", profiles: new Set(["applicant"]) });
    mocks.writable.mockRejectedValueOnce(new EventReadOnlyError());

    await expect(runApplicationWorkflow({ ...base, operation: { action: "invite" } })).rejects.toMatchObject({
      code: "event_read_only",
      message: EventReadOnlyError.MESSAGE,
    });
    expect(mocks.lock).toHaveBeenCalledWith(expect.anything(), "org", "app", expect.any(Array), {
      eventWritable: false,
    });
    expect(mocks.writable).toHaveBeenCalledWith(expect.anything(), "org", "event-1");
    expect(mocks.email).not.toHaveBeenCalled();
    expect(mocks.updates).not.toHaveBeenCalled();
    expect(mocks.inserts).not.toHaveBeenCalled();
  });
  it("records an accepted, unrecorded invitation on an archived event without sending it again", async () => {
    // The provider accepted the invitation, the record step failed, then the event was archived.
    mocks.receipt.mockResolvedValue({ interviewerId: "interviewer", status: "accepted" });
    mocks.writable.mockRejectedValue(new Error("the event check must not run for an accepted invitation"));
    mocks.rows.push([{ id: "interviewer" }], [app], [applicant]);

    await runApplicationWorkflow({ ...base, operation: { action: "invite" } });

    expect(mocks.writable).not.toHaveBeenCalled();
    expect(mocks.email).not.toHaveBeenCalled();
    expect(mocks.updates).toHaveBeenCalledWith(profiles, { status: "invite_sent" });
    expect(mocks.inserts).toHaveBeenCalledWith(expect.objectContaining({ action: "interview_invite_sent" }));
  });
  it.each([
    ["no receipt", null],
    ["a pending receipt", { interviewerId: "other-admin", status: "pending" }],
    ["a failed receipt", { interviewerId: "other-admin", status: "failed" }],
  ])("refuses an interviewer reassignment with %s on an archived event after the lock", async (_label, receipt) => {
    // playa-0i3qp.11.2.33 PR3a review: only an accepted (delivered) rebook invitation is recovered.
    const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors/errors");
    mocks.lock.mockResolvedValueOnce({ userId: "applicant", eventId: "event-1", profiles: new Set(["applicant"]) });
    mocks.receipt.mockResolvedValue(receipt);
    mocks.writable.mockRejectedValueOnce(new EventReadOnlyError());

    await expect(
      runApplicationWorkflow({ ...base, operation: { action: "assign_interviewer", interviewerId: "other-admin" } }),
    ).rejects.toMatchObject({ code: "event_read_only" });
    expect(mocks.lock).toHaveBeenCalledWith(expect.anything(), "org", "app", expect.any(Array), {
      eventWritable: false,
    });
    expect(mocks.writable).toHaveBeenCalledWith(expect.anything(), "org", "event-1");
    expect(mocks.email).not.toHaveBeenCalled();
    expect(mocks.updates).not.toHaveBeenCalled();
    expect(mocks.inserts).not.toHaveBeenCalled();
  });
  it("skips the event check for a reassignment whose rebook invitation was already accepted", async () => {
    mocks.receipt.mockResolvedValue({ interviewerId: "other-admin", status: "accepted" });
    mocks.writable.mockRejectedValue(new Error("the event check must not run for an accepted invitation"));

    await runApplicationWorkflow({
      ...base,
      operation: { action: "assign_interviewer", interviewerId: "other-admin" },
    }).catch(() => undefined);

    expect(mocks.writable).not.toHaveBeenCalled();
    expect(mocks.email).not.toHaveBeenCalled();
  });
  it("reports a conflict when the applicant changed before the phase-1 lock", async () => {
    const { ConflictError } = await import("@playa-os/portal-infra/errors/errors");
    mocks.lock.mockRejectedValueOnce(new ConflictError("changed"));

    await expect(
      runApplicationWorkflow({ ...base, operation: { action: "red_flag", flag: "Concern" } }),
    ).rejects.toMatchObject({ code: "conflict" });
    expect(mocks.updates).not.toHaveBeenCalled();
  });
});
