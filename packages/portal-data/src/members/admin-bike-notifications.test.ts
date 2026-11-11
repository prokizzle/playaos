import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  camp: vi.fn(),
  org: vi.fn(),
  profile: vi.fn(),
  docs: vi.fn(),
  signatures: vi.fn(),
  where: vi.fn(),
  send: vi.fn(),
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      campYears: { findFirst: mocks.camp },
      organizations: { findFirst: mocks.org },
      profiles: { findFirst: mocks.profile },
      documents: { findMany: mocks.docs },
      documentSignatures: { findMany: mocks.signatures },
    },
    select: () => ({ from: () => ({ innerJoin: () => ({ where: mocks.where }) }) }),
  },
}));
vi.mock("../email/client", () => ({ sendEmail: mocks.send }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

import { nudgeBikeInterest, sendBikeBookingLink } from "./admin-bike-notifications";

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
beforeEach(() => {
  vi.resetAllMocks();
  mocks.camp.mockResolvedValue({ year: 2030 });
  mocks.org.mockResolvedValue({
    slug: "waffles",
    customDomain: "camp.example.com",
    customDomainVerifiedAt: "2026-01-01",
  });
  mocks.docs.mockResolvedValue([]);
  mocks.signatures.mockResolvedValue([]);
  mocks.send.mockResolvedValue({ success: true });
});
describe("bike interest notification gates", () => {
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
    expect(await nudgeBikeInterest("org", 2026)).toEqual({ sent: 1, failed: 0 });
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
    expect(element.props.origin).toBe("https://camp.example.com");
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
    expect(await nudgeBikeInterest("org", 2026)).toEqual({ sent: 1, failed: 2 });
  });
  it("fails closed when no active year is configured", async () => {
    mocks.camp.mockResolvedValue(undefined);
    await expect(nudgeBikeInterest("org", 2026)).rejects.toThrow("Camp year 2026 not found");
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("booking reports failed delivery", async () => {
    mocks.profile.mockResolvedValue(member);
    mocks.send.mockResolvedValue({ success: false });
    await expect(sendBikeBookingLink("org", "member")).rejects.toThrow("Couldn't send the booking link");
  });
});
