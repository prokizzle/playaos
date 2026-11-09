import { beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";
import type { RenderableEventScope } from "@/lib/request-event-scope";

/**
 * The readiness section reads the scope the dashboard page rendered (ADR-132): gate readiness for
 * the rendered event, where event profile saves land, or the annual gate view; dues, documents and
 * shelter get the same scope. It never resolves a year or an event of its own.
 */

const mocks = vi.hoisted(() => ({
  getGateStatuses: vi.fn(),
  hasPaidBaseDues: vi.fn(),
  fetchRequiredAndSignedDocs: vi.fn(),
  getCurrentShelterAssignment: vi.fn(),
  requireOrgContext: vi.fn(),
  requireAdminContext: vi.fn(),
}));

vi.mock("next/headers", () => ({ headers: vi.fn().mockResolvedValue(new Headers()) }));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { query: { profiles: { findFirst: vi.fn().mockResolvedValue({ role: "member", referralCode: null }) } } },
}));
vi.mock("@playa-os/db/schema", () => ({ profiles: { id: "profiles.id", orgId: "profiles.orgId" } }));
vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: mocks.requireOrgContext,
  requireAdminContext: mocks.requireAdminContext,
}));
vi.mock("@playa-os/portal-data/gates/server", () => ({ getGateStatuses: mocks.getGateStatuses }));
vi.mock("@/lib/request-origin", () => ({ buildPortalRequestUrl: vi.fn().mockResolvedValue(null) }));
vi.mock("@/config/camp", () => ({ getCampFeatures: () => ({ offersMeals: false }) }));
vi.mock("@/components/dashboard/camp-readiness-checklist", () => ({ CampReadinessChecklist: () => null }));
vi.mock("@/components/dashboard/getting-started-checklist", () => ({ GettingStartedChecklist: () => null }));
vi.mock("../components/dietary-info", () => ({ DietaryInfo: () => null }));
vi.mock("../components/documents-needed-cta", () => ({ DocumentsNeededCta: () => null }));
vi.mock("../components/referral-link", () => ({ ReferralLink: () => null }));
vi.mock("../queries/camp-settings", () => ({ getCampSettingsMap: vi.fn().mockResolvedValue({}) }));
vi.mock("../queries/documents", () => ({ fetchRequiredAndSignedDocs: mocks.fetchRequiredAndSignedDocs }));
vi.mock("../queries/dues", () => ({ hasPaidBaseDues: mocks.hasPaidBaseDues }));
vi.mock("../queries/shelter", () => ({ getCurrentShelterAssignment: mocks.getCurrentShelterAssignment }));
vi.mock("../selectors/onboarding-status", () => ({ computeOnboardingStatus: vi.fn().mockReturnValue({}) }));
vi.mock("../selectors/pending-documents", () => ({
  mapPendingDocuments: vi.fn().mockReturnValue({ pendingDocuments: [] }),
}));

import { ReadinessSection } from "./readiness-section";

const EVENT_A = eventScopeFixture({ id: "event-1" }, 2026);
const ANNUAL: RenderableEventScope = { kind: "annual", year: 2026 };

describe("ReadinessSection", () => {
  beforeEach(() => {
    for (const mock of Object.values(mocks)) mock.mockReset();
    mocks.requireOrgContext.mockResolvedValue({ orgId: "org-1", profileId: "user-1", role: "member" });
    mocks.getGateStatuses.mockResolvedValue({});
    mocks.hasPaidBaseDues.mockResolvedValue(false);
    mocks.fetchRequiredAndSignedDocs.mockResolvedValue({ required: [], signed: [] });
    mocks.getCurrentShelterAssignment.mockResolvedValue(null);
  });

  it("reads gate readiness for the rendered event, where event profile saves land", async () => {
    // Act
    await ReadinessSection({ scope: EVENT_A });

    // Assert
    expect(mocks.getGateStatuses).toHaveBeenCalledWith("user-1", "org-1", {
      kind: "event",
      eventId: "event-1",
      year: 2026,
    });
  });

  it("keeps the annual gate view on the annual path, in the scope's year (playa-0i3qp.11.4.8)", async () => {
    // Act
    await ReadinessSection({ scope: ANNUAL });

    // Assert
    expect(mocks.getGateStatuses).toHaveBeenCalledWith("user-1", "org-1", { kind: "annual", year: 2026 });
  });

  it.each<[string, RenderableEventScope]>([
    ["event", EVENT_A],
    ["annual", ANNUAL],
  ])("hands the %s scope to dues, documents and shelter", async (_kind, scope) => {
    // Act
    await ReadinessSection({ scope });

    // Assert
    expect(mocks.hasPaidBaseDues).toHaveBeenCalledWith("user-1", "org-1", scope);
    expect(mocks.fetchRequiredAndSignedDocs).toHaveBeenCalledWith("user-1", "org-1", scope);
    expect(mocks.getCurrentShelterAssignment).toHaveBeenCalledWith("user-1", "org-1", scope);
  });
});
