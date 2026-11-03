import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getGateStatuses: vi.fn(),
  getRequestEventContext: vi.fn(),
}));

vi.mock("next/headers", () => ({ headers: vi.fn().mockResolvedValue(new Headers()) }));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { query: { profiles: { findFirst: vi.fn().mockResolvedValue({ role: "member", referralCode: null }) } } },
}));
vi.mock("@playa-os/db/schema", () => ({ profiles: { id: "profiles.id", orgId: "profiles.orgId" } }));
vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: vi.fn().mockResolvedValue({ orgId: "org-1", profileId: "user-1", role: "member" }),
}));
vi.mock("@playa-os/portal-data/gates/server", () => ({ getGateStatuses: mocks.getGateStatuses }));
vi.mock("@/lib/request-event-context", () => ({ getRequestEventContext: mocks.getRequestEventContext }));
vi.mock("@/lib/request-origin", () => ({ buildPortalRequestUrl: vi.fn().mockResolvedValue(null) }));
vi.mock("@/config/camp", () => ({ getCampFeatures: () => ({ offersMeals: false }) }));
vi.mock("@/components/dashboard/camp-readiness-checklist", () => ({ CampReadinessChecklist: () => null }));
vi.mock("@/components/dashboard/getting-started-checklist", () => ({ GettingStartedChecklist: () => null }));
vi.mock("../components/dietary-info", () => ({ DietaryInfo: () => null }));
vi.mock("../components/documents-needed-cta", () => ({ DocumentsNeededCta: () => null }));
vi.mock("../components/referral-link", () => ({ ReferralLink: () => null }));
vi.mock("../queries/active-year", () => ({ resolveActiveYear: vi.fn().mockResolvedValue({ year: 2026 }) }));
vi.mock("../queries/camp-settings", () => ({ getCampSettingsMap: vi.fn().mockResolvedValue({}) }));
vi.mock("../queries/documents", () => ({
  fetchRequiredAndSignedDocs: vi.fn().mockResolvedValue({ required: [], signed: [] }),
}));
vi.mock("../queries/dues", () => ({ hasPaidBaseDues: vi.fn().mockResolvedValue(false) }));
vi.mock("../queries/shelter", () => ({ getCurrentShelterAssignment: vi.fn().mockResolvedValue(null) }));
vi.mock("../selectors/onboarding-status", () => ({ computeOnboardingStatus: vi.fn().mockReturnValue({}) }));
vi.mock("../selectors/pending-documents", () => ({
  mapPendingDocuments: vi.fn().mockReturnValue({ pendingDocuments: [] }),
}));

import { ReadinessSection } from "./readiness-section";

describe("ReadinessSection", () => {
  beforeEach(() => {
    mocks.getGateStatuses.mockReset();
    mocks.getGateStatuses.mockResolvedValue({});
    mocks.getRequestEventContext.mockReset();
  });

  it("reads gate readiness for the selected event, where event profile saves land", async () => {
    mocks.getRequestEventContext.mockResolvedValue({ id: "event-1" });

    await ReadinessSection();

    expect(mocks.getRequestEventContext).toHaveBeenCalledWith(
      { orgId: "org-1", profileId: "user-1", role: "member" },
      "read_member_event",
    );
    expect(mocks.getGateStatuses).toHaveBeenCalledWith("user-1", "org-1", "event-1");
  });

  it("keeps the annual gate view when no event is selected", async () => {
    mocks.getRequestEventContext.mockResolvedValue(undefined);

    await ReadinessSection();

    expect(mocks.getGateStatuses).toHaveBeenCalledWith("user-1", "org-1", undefined);
  });
});
