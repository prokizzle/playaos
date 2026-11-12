import { orgOrigin } from "@playa-os/shared";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  camp: vi.fn(),
  event: vi.fn(),
  org: vi.fn(),
  profile: vi.fn(),
  docs: vi.fn(),
  signatures: vi.fn(),
  where: vi.fn(),
  interest: vi.fn(),
  send: vi.fn(),
}));
vi.mock("@playa-os/db/client", () => {
  const chain: Record<string, unknown> = {};
  Object.assign(chain, { from: () => chain, innerJoin: () => chain, where: mocks.where });
  return {
    dbAdmin: {
      query: {
        campYears: { findFirst: mocks.camp },
        events: { findFirst: mocks.event },
        organizations: { findFirst: mocks.org },
        profiles: { findFirst: mocks.profile },
        documents: { findMany: mocks.docs },
        documentSignatures: { findMany: mocks.signatures },
      },
      select: () => chain,
    },
  };
});
vi.mock("../dustjunkie/interest", () => ({ listBikeInterestForEvent: mocks.interest }));
vi.mock("../email/client", () => ({ sendEmail: mocks.send }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

import { nudgeBikeInterest, sendBikeBookingLink } from "./admin-bike-notifications";

const ANNUAL = { eventId: null, year: 2026 };
const EVENT = { eventId: "event-burn", year: 2026 };
const dialect = new PgDialect();
const rendered = (value: unknown) => dialect.sqlToQuery(value as Parameters<PgDialect["sqlToQuery"]>[0]);

const member = {
  id: "member",
  email: "ada@example.com",
  firstName: "Ada",
  lastName: "L",
  phone: "123",
  emergencyContactName: "Grace",
  emergencyContactPhone: "456",
  dietaryRestrictions: ["none"],
  tshirtSize: "M",
};
const answer = (userId: string, wantsBikeRental: boolean | null) => ({ userId, wantsBikeRental });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.camp.mockResolvedValue({ year: 2026 });
  mocks.event.mockResolvedValue({ id: "event-burn" });
  mocks.org.mockResolvedValue({
    slug: "waffles",
    customDomain: "camp.example.com",
    customDomainVerifiedAt: "2026-01-01",
  });
  mocks.docs.mockResolvedValue([]);
  mocks.signatures.mockResolvedValue([]);
  mocks.interest.mockResolvedValue([]);
  mocks.send.mockResolvedValue({ success: true });
});

describe("bike interest nudge, annual scope", () => {
  it("accepts confirmed shelter bypass, filters incomplete profiles and unsigned documents, ignores broken docs", async () => {
    mocks.where
      .mockResolvedValueOnce([
        { member, shelterWizardDone: false },
        { member: { ...member, id: "incomplete", phone: null }, shelterWizardDone: true },
        { member: { ...member, id: "unsigned" }, shelterWizardDone: true },
        { member: { ...member, id: "no-shelter" }, shelterWizardDone: false },
      ])
      .mockResolvedValueOnce([{ userId: "member" }]);
    mocks.docs.mockResolvedValue([
      { id: "required", content: "<p>Terms</p>" },
      { id: "broken", content: null },
    ]);
    mocks.signatures.mockResolvedValue([
      { userId: "member", documentId: "required" },
      { userId: "no-shelter", documentId: "required" },
    ]);
    expect(await nudgeBikeInterest("org", ANNUAL)).toEqual({ sent: 1, failed: 0 });
    expect(mocks.send).toHaveBeenCalledTimes(1);
    expect(mocks.send).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: "org",
        memberId: "member",
        to: "ada@example.com",
        emailType: "member_logistics_notification",
      }),
    );
    const element = mocks.send.mock.calls[0][0].react;
    // The link carries the annual year so the answer page saves to it, not the configured default.
    expect(element.props.href).toBe("https://camp.example.com/member/bike-interest?year=2026");
    expect(mocks.event).not.toHaveBeenCalled();
    expect(mocks.interest).not.toHaveBeenCalled();
  });

  it("reads only the year's event-less shelters and documents", async () => {
    mocks.where.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    await nudgeBikeInterest("org", ANNUAL);
    const shelterWhere = rendered(mocks.where.mock.calls[1][0]);
    expect(shelterWhere.sql).toContain('"shelters"."event_id" is null');
    const docWhere = rendered(mocks.docs.mock.calls[0][0].where);
    expect(docWhere.sql).toContain('"documents"."event_id" is null');
    expect(docWhere.params).toContain(2026);
  });

  it("counts delivery failures and missing emails without aborting other recipients", async () => {
    mocks.where
      .mockResolvedValueOnce([
        { member, shelterWizardDone: true },
        { member: { ...member, id: "no-email", email: null }, shelterWizardDone: true },
        { member: { ...member, id: "throws" }, shelterWizardDone: true },
      ])
      .mockResolvedValueOnce([]);
    mocks.send.mockResolvedValueOnce({ success: true }).mockRejectedValueOnce(new Error("provider down"));
    expect(await nudgeBikeInterest("org", ANNUAL)).toEqual({ sent: 1, failed: 2 });
  });

  it("fails closed when the camp year does not exist", async () => {
    mocks.camp.mockResolvedValue(undefined);
    await expect(nudgeBikeInterest("org", ANNUAL)).rejects.toThrow("Camp year 2026 not found");
    expect(mocks.send).not.toHaveBeenCalled();
  });
});

describe("bike interest nudge, event scope (playa-0i3qp.11.4.21)", () => {
  it("emails only the event's unanswered participants who pass the gates", async () => {
    // The participation query already drops declined, cancelled and not_attending rows; these are
    // the rows it returns. "answered-yes" and "answered-no" answered for the event.
    mocks.where
      .mockResolvedValueOnce([
        { member, shelterWizardDone: true },
        { member: { ...member, id: "answered-yes" }, shelterWizardDone: true },
        { member: { ...member, id: "answered-no" }, shelterWizardDone: true },
      ])
      .mockResolvedValueOnce([]);
    mocks.interest.mockResolvedValue([
      answer("member", null),
      answer("answered-yes", true),
      answer("answered-no", false),
    ]);
    expect(await nudgeBikeInterest("org", EVENT)).toEqual({ sent: 1, failed: 0 });
    expect(mocks.send).toHaveBeenCalledTimes(1);
    expect(mocks.send.mock.calls[0][0].memberId).toBe("member");
    expect(mocks.interest).toHaveBeenCalledWith("org", "event-burn", 2026);
    expect(mocks.camp).not.toHaveBeenCalled();
    // The link carries the event so the answer page reads and saves that event's answer.
    expect(mocks.send.mock.calls[0][0].react.props.href).toBe(
      "https://camp.example.com/member/bike-interest?eventId=event-burn&year=2026",
    );
  });

  it("never emails a participant the event's answer list leaves out", async () => {
    // listBikeInterestForEvent drops declined, cancelled and not_attending participations, so a
    // candidate missing from it is never treated as unanswered.
    mocks.where.mockResolvedValueOnce([{ member: { ...member, id: "declined" }, shelterWizardDone: true }]);
    mocks.where.mockResolvedValueOnce([]);
    mocks.interest.mockResolvedValue([]);
    expect(await nudgeBikeInterest("org", EVENT)).toEqual({ sent: 0, failed: 0 });
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("filters participations to member-visible statuses that answered attendance and are attending", async () => {
    mocks.where.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    await nudgeBikeInterest("org", EVENT);
    const participation = rendered(mocks.where.mock.calls[0][0]);
    expect(participation.sql).toContain('"event_participations"."event_id" =');
    expect(participation.sql).toContain('"event_participations"."status" in');
    expect(participation.params).not.toContain("declined");
    expect(participation.params).not.toContain("cancelled");
    expect(participation.sql).toContain('"event_participations"."attendance_response" is not null');
    expect(participation.sql).toContain('"event_participations"."attendance_response" <>');
    expect(participation.params).toContain("not_attending");
    expect(participation.sql).toContain('"camp_participation_details"."transport_mode" is not null');
  });

  it("reads the event's shelters, the event's and the year's shared documents, and this event's signatures", async () => {
    mocks.where
      .mockResolvedValueOnce([{ member, shelterWizardDone: false }])
      .mockResolvedValueOnce([{ userId: "member" }]);
    mocks.interest.mockResolvedValue([answer("member", null)]);
    mocks.docs.mockResolvedValue([{ id: "waiver", content: "<p>Terms</p>" }]);
    mocks.signatures.mockResolvedValue([{ userId: "member", documentId: "waiver" }]);
    expect(await nudgeBikeInterest("org", EVENT)).toEqual({ sent: 1, failed: 0 });

    const shelterWhere = rendered(mocks.where.mock.calls[1][0]);
    expect(shelterWhere.sql).toContain('"shelters"."event_id" =');
    expect(shelterWhere.params).toContain("event-burn");
    const docWhere = rendered(mocks.docs.mock.calls[0][0].where);
    expect(docWhere.sql).toMatch(/"documents"\."event_id" = \$\d+ or \("documents"\."event_id" is null and/);
    const signatureWhere = rendered(mocks.signatures.mock.calls[0][0].where);
    expect(signatureWhere.sql).toContain('"document_signatures"."event_id" =');
    expect(signatureWhere.sql).toContain('"document_signatures"."event_id" is null');
  });

  it("does not count a signature for another event", async () => {
    mocks.where.mockResolvedValueOnce([{ member, shelterWizardDone: true }]).mockResolvedValueOnce([]);
    mocks.interest.mockResolvedValue([answer("member", null)]);
    mocks.docs.mockResolvedValue([{ id: "waiver", content: "<p>Terms</p>" }]);
    // The signature query is scoped to this event, so another event's signature never comes back.
    mocks.signatures.mockResolvedValue([]);
    expect(await nudgeBikeInterest("org", EVENT)).toEqual({ sent: 0, failed: 0 });
  });

  it("carries the nudge's year for an event with no year of its own", async () => {
    mocks.where.mockResolvedValueOnce([{ member, shelterWizardDone: true }]).mockResolvedValueOnce([]);
    mocks.interest.mockResolvedValue([answer("member", null)]);
    expect(await nudgeBikeInterest("org", { eventId: "event-burn", year: 2031 })).toEqual({ sent: 1, failed: 0 });
    expect(mocks.send.mock.calls[0][0].react.props.href).toBe(
      "https://camp.example.com/member/bike-interest?eventId=event-burn&year=2031",
    );
  });

  it("links to the camp's portal origin when it has no verified custom domain (playa-0i3qp.11.108)", async () => {
    // apps/portal serves /member/bike-interest, which forwards to the profile's Bike Rental section.
    mocks.org.mockResolvedValue({ slug: "waffles", customDomain: "camp.example.com", customDomainVerifiedAt: null });
    mocks.where.mockResolvedValueOnce([{ member, shelterWizardDone: true }]).mockResolvedValueOnce([]);
    mocks.interest.mockResolvedValue([answer("member", null)]);
    expect(await nudgeBikeInterest("org", EVENT)).toEqual({ sent: 1, failed: 0 });
    expect(mocks.send.mock.calls[0][0].react.props.href).toBe(
      `${orgOrigin("waffles")}/member/bike-interest?eventId=event-burn&year=2026`,
    );
  });

  it("refuses a draft event before emailing anyone", async () => {
    // A draft is admin-only, so its participants would get a 404 from the link.
    mocks.event.mockResolvedValue({ id: "event-burn", status: "draft" });
    await expect(nudgeBikeInterest("org", EVENT)).rejects.toMatchObject({ code: "validation", reason: "EVENT_DRAFT" });
    expect(mocks.where).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("is not found for an event outside the camp", async () => {
    mocks.event.mockResolvedValue(undefined);
    await expect(nudgeBikeInterest("org", EVENT)).rejects.toThrow("Event not found");
    expect(mocks.send).not.toHaveBeenCalled();
  });
});

describe("booking link", () => {
  it("reports failed delivery", async () => {
    mocks.profile.mockResolvedValue(member);
    mocks.send.mockResolvedValue({ success: false });
    await expect(sendBikeBookingLink("org", "member")).rejects.toThrow("Couldn't send the booking link");
  });

  it("links to the member bikes page", async () => {
    mocks.profile.mockResolvedValue(member);
    await sendBikeBookingLink("org", "member");
    expect(mocks.send.mock.calls[0][0].react.props.href).toBe("https://camp.example.com/member/bikes");
  });
});
