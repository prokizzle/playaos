import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  org: vi.fn(),
  select: vi.fn(),
  send: vi.fn(),
  template: vi.fn(),
  log: vi.fn(),
  wheres: [] as unknown[],
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { query: { organizations: { findFirst: mocks.org } }, select: mocks.select },
}));
vi.mock("../email/client", () => ({ sendBulkEmails: mocks.send }));
vi.mock("../email/templates/meeting-invitation", () => ({ MeetingInvitationEmail: mocks.template }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: mocks.log }));
vi.mock("@playa-os/shared", () => ({ orgOrigin: (slug: string) => `https://${slug}.playaos.app` }));
vi.mock("drizzle-orm", async (importOriginal) => ({
  ...(await importOriginal<typeof import("drizzle-orm")>()),
  eq: (column: { name: string }, value: unknown) => ({ eq: [column.name, value] }),
  inArray: (column: { name: string }, value: unknown) => ({ in: [column.name, value] }),
  and: (...values: unknown[]) => ({ and: values }),
}));

import { applications, eventParticipations, memberCampYears } from "@playa-os/db/schema";

import { type MeetingInvitationInput, sendMeetingInvitations } from "./notifications";

const meeting: MeetingInvitationInput = {
  id: "meeting-a",
  year: 2032,
  title: "Camp prep",
  description: null,
  isMandatory: true,
  targetGroup: "all_members",
  dateOptions: [{ startsAt: "2032-05-01T12:00:00Z", location: "Zoom" }],
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.wheres.length = 0;
  mocks.org.mockResolvedValue({
    slug: "waffles",
    customDomain: "unverified.example.com",
    customDomainVerifiedAt: null,
  });
  mocks.send.mockResolvedValue({ succeeded: 1, failed: 0, total: 1 });
  mocks.template.mockReturnValue(null);
  mocks.select.mockImplementation(() => ({
    from: (table: unknown) => ({
      where: (predicate: unknown) => {
        mocks.wheres.push(predicate);
        if (table === memberCampYears || table === applications || table === eventParticipations)
          return { subquery: predicate };
        return Promise.resolve([{ id: "member-a", email: "ada@example.com", firstName: "Ada", name: "Ada Lovelace" }]);
      },
    }),
  }));
});

describe("meeting invitations", () => {
  it("uses committed meeting year for membership and verified camp origin for links", async () => {
    await sendMeetingInvitations("org-a", meeting);
    expect(mocks.wheres).toContainEqual({ and: [{ eq: ["org_id", "org-a"] }, { eq: ["year", 2032] }] });
    expect(mocks.wheres.at(-1)).toEqual(
      expect.objectContaining({ and: expect.arrayContaining([{ eq: ["org_id", "org-a"] }]) }),
    );
    expect(mocks.template).toHaveBeenCalledWith(
      expect.objectContaining({ firstName: "Ada", rsvpUrl: "https://waffles.playaos.app/member/meetings" }),
    );
    expect(mocks.send).toHaveBeenCalledWith(
      [expect.objectContaining({ memberId: "member-a", to: "ada@example.com" })],
      "meeting_invitation",
      "org-a",
    );
  });
  it("restricts admin audiences to admin/super_admin even without a provider segment", async () => {
    await sendMeetingInvitations("org-a", { ...meeting, targetGroup: "admins" });
    expect(mocks.wheres).toEqual([{ and: [{ eq: ["org_id", "org-a"] }, { in: ["role", ["admin", "super_admin"]] }] }]);
  });
  it("requires approved virgin applications of the meeting year's annual rows and membership in the org", async () => {
    await sendMeetingInvitations("org-a", { ...meeting, targetGroup: "virgin_burners" });
    expect(mocks.wheres).toContainEqual({ and: [{ eq: ["org_id", "org-a"] }, { eq: ["year", 2032] }] });
    expect(mocks.wheres).toContainEqual({
      and: [
        { eq: ["org_id", "org-a"] },
        // Annual applications only: a same-year event's applications never match (playa-0i3qp.11.100).
        { and: [{ eq: ["year", 2032] }, expect.objectContaining({ queryChunks: expect.any(Array) })] },
        { eq: ["status", "approved"] },
        { eq: ["burning_man_before", false] },
      ],
    });
  });
  it("invites only admins who take part in the event for an event admin meeting (ADR-132)", async () => {
    await sendMeetingInvitations("org-a", { ...meeting, eventId: "event-a", targetGroup: "admins" });
    const participants = {
      and: [
        { eq: ["org_id", "org-a"] },
        { eq: ["event_id", "event-a"] },
        { in: ["status", ["pending", "confirmed", "waitlisted", "legacy_unknown"]] },
      ],
    };
    expect(mocks.wheres).toContainEqual(participants);
    expect(mocks.wheres.at(-1)).toEqual({
      and: [
        { eq: ["org_id", "org-a"] },
        { in: ["id", { subquery: participants }] },
        { in: ["role", ["admin", "super_admin"]] },
      ],
    });
  });
  it("invites the meeting event's participants, not the year's members, on the event path (ADR-132)", async () => {
    await sendMeetingInvitations("org-a", { ...meeting, eventId: "event-a", targetGroup: "virgin_burners" });
    expect(mocks.wheres).toContainEqual({
      and: [
        { eq: ["org_id", "org-a"] },
        { eq: ["event_id", "event-a"] },
        { in: ["status", ["pending", "confirmed", "waitlisted", "legacy_unknown"]] },
      ],
    });
    expect(mocks.wheres).toContainEqual({
      and: [
        { eq: ["org_id", "org-a"] },
        { eq: ["event_id", "event-a"] },
        { eq: ["status", "approved"] },
        { eq: ["burning_man_before", false] },
      ],
    });
    expect(mocks.wheres).not.toContainEqual({ and: [{ eq: ["org_id", "org-a"] }, { eq: ["year", 2032] }] });
  });
  it("uses a verified custom domain", async () => {
    mocks.org.mockResolvedValue({
      slug: "waffles",
      customDomain: "camp.example.com",
      customDomainVerifiedAt: "2032-01-01",
    });
    await sendMeetingInvitations("org-a", meeting);
    expect(mocks.template).toHaveBeenCalledWith(
      expect.objectContaining({ rsvpUrl: "https://camp.example.com/member/meetings" }),
    );
  });
  it("logs delivery failure and never rejects after meeting creation", async () => {
    mocks.send.mockRejectedValue(new Error("Provider unavailable"));
    await expect(sendMeetingInvitations("org-a", meeting)).resolves.toBeUndefined();
    expect(mocks.log).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ action: "sendMeetingInvitations" }),
    );
  });
  it("reports partial failures returned by the shared bulk sender", async () => {
    mocks.send.mockResolvedValue({ succeeded: 0, failed: 1, total: 1 });
    await sendMeetingInvitations("org-a", meeting);
    expect(mocks.log).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ extra: { orgId: "org-a", meetingId: "meeting-a", failed: 1, total: 1 } }),
    );
  });
});
