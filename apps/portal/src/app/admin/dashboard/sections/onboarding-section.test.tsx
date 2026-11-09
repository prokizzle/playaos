import { beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

const { mockGetOnboardingProgress } = vi.hoisted(() => ({ mockGetOnboardingProgress: vi.fn() }));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: vi.fn().mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" }),
}));
vi.mock("@playa-os/portal-data/onboarding/progress", () => ({ getOnboardingProgress: mockGetOnboardingProgress }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("@playa-os/portal-ui/admin/onboarding-checklist", () => ({ OnboardingChecklist: () => null }));
vi.mock("../onboarding-actions", () => ({ dismissOnboardingAction: vi.fn() }));

const { OnboardingSection } = await import("./onboarding-section");

describe("OnboardingSection scope (playa-0i3qp.11.4.8)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetOnboardingProgress.mockResolvedValue({ dismissed: true, allComplete: false, items: [] });
  });

  it("reads progress in the rendered event's scope", async () => {
    await OnboardingSection({ scope: eventScopeFixture({ id: "event-1" }, 2030) });

    expect(mockGetOnboardingProgress).toHaveBeenCalledWith("org-1", { kind: "event", eventId: "event-1", year: 2030 });
  });

  it("reads progress in the annual year", async () => {
    await OnboardingSection({ scope: { kind: "annual", year: 2031 } });

    expect(mockGetOnboardingProgress).toHaveBeenCalledWith("org-1", { kind: "annual", year: 2031 });
  });

  it("passes no scope when the request names none, so the event step asks for a choice", async () => {
    await OnboardingSection({ scope: null });

    expect(mockGetOnboardingProgress).toHaveBeenCalledWith("org-1", null);
  });
});
