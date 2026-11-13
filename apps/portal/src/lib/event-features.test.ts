import { ORG_FEATURES, type OrgFeature } from "@playa-os/casl/abilities";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireAdminContext: vi.fn(),
  requireOrgContext: vi.fn(),
  readRequestEventSelection: vi.fn(),
  getMemberRequestEventScope: vi.fn(),
  getEffectiveEventFeatures: vi.fn(),
}));

class NotFound extends Error {}
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new NotFound("NEXT_NOT_FOUND");
  },
}));
vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mocks.requireAdminContext,
  requireOrgContext: mocks.requireOrgContext,
}));
vi.mock("@playa-os/portal-data/org/event-features", () => ({
  getEffectiveEventFeatures: mocks.getEffectiveEventFeatures,
}));
vi.mock("./request-event-scope", () => ({ getMemberRequestEventScope: mocks.getMemberRequestEventScope }));
vi.mock("./request-event-context", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./request-event-context")>()),
  readRequestEventSelection: mocks.readRequestEventSelection,
}));

import { getRequestEventFeatures, requireEventFeature, requireEventFeatureInScope } from "./event-features";

const CTX = { orgId: "org-1", profileId: "profile-1", role: "admin" };

function featuresWithout(...disabled: OrgFeature[]) {
  return Object.fromEntries(ORG_FEATURES.map((feature) => [feature, !disabled.includes(feature)]));
}

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.requireAdminContext.mockResolvedValue(CTX);
  mocks.requireOrgContext.mockResolvedValue({ ...CTX, role: "member" });
  mocks.readRequestEventSelection.mockResolvedValue({ status: "selected", event: { id: "event-1" } });
  mocks.getMemberRequestEventScope.mockResolvedValue({ kind: "event", event: { id: "event-1" }, year: 2026 });
  mocks.getEffectiveEventFeatures.mockResolvedValue(featuresWithout("KitchenManagement"));
});

describe("requireEventFeature", () => {
  it("answers 404 when the feature is off for the selected event", async () => {
    await expect(requireEventFeature("KitchenManagement", "admin")).rejects.toBeInstanceOf(NotFound);
  });

  it("lets the page render when the feature is on", async () => {
    await expect(requireEventFeature("ShiftScheduling", "admin")).resolves.toBeUndefined();
  });

  it("answers 404 when the org or event no longer resolves", async () => {
    mocks.getEffectiveEventFeatures.mockResolvedValue(null);
    await expect(requireEventFeature("ShiftScheduling", "member")).rejects.toBeInstanceOf(NotFound);
  });

  it("answers 404 for an explicit event the actor cannot use", async () => {
    mocks.readRequestEventSelection.mockResolvedValue({ status: "not_found" });
    await expect(requireEventFeature("ShiftScheduling", "admin")).rejects.toBeInstanceOf(NotFound);
    expect(mocks.getEffectiveEventFeatures).not.toHaveBeenCalled();
  });
});

describe("getRequestEventFeatures", () => {
  it("re-checks admin access and manages the selected event on the admin surface", async () => {
    await getRequestEventFeatures("admin");
    expect(mocks.requireAdminContext).toHaveBeenCalled();
    expect(mocks.requireOrgContext).not.toHaveBeenCalled();
    expect(mocks.readRequestEventSelection).toHaveBeenCalledWith(CTX, "manage");
    expect(mocks.getEffectiveEventFeatures).toHaveBeenCalledWith("org-1", "event-1");
  });

  it("resolves the member scope, reading only published member events, on the member surface", async () => {
    await getRequestEventFeatures("member");
    expect(mocks.requireAdminContext).not.toHaveBeenCalled();
    expect(mocks.readRequestEventSelection).not.toHaveBeenCalled();
    const [actor, operation, options] = mocks.getMemberRequestEventScope.mock.calls[0];
    expect(actor).toEqual({ ...CTX, role: "member" });
    expect(operation).toBe("read_member_event");
    expect(options.allowEvent({ status: "draft" })).toBe(false);
    expect(options.allowEvent({ status: "published" })).toBe(true);
  });

  it.each([
    ["an annual year", { kind: "annual", year: 2026 }],
    ["a year with several events", { kind: "event_required", year: 2026, candidates: [] }],
    ["a link for another year", { kind: "year_not_current", year: 2025, configuredYear: 2026 }],
  ])("falls back to the org's own features for %s", async (_label, scope) => {
    mocks.getMemberRequestEventScope.mockResolvedValue(scope);
    await getRequestEventFeatures("member");
    expect(mocks.getEffectiveEventFeatures).toHaveBeenCalledWith("org-1", null);
  });

  it("uses the event a member year selection resolved to (Copilot r4558693453)", async () => {
    // The raw selection is a year, which names no event; the scope resolved the year's single event.
    mocks.readRequestEventSelection.mockResolvedValue({ status: "year", year: 2026, source: "url" });
    mocks.getMemberRequestEventScope.mockResolvedValue({ kind: "event", event: { id: "sole-event" }, year: 2026 });
    await getRequestEventFeatures("member");
    expect(mocks.getEffectiveEventFeatures).toHaveBeenCalledWith("org-1", "sole-event");
  });

  it("answers 404 for a member event the scope rejected", async () => {
    mocks.getMemberRequestEventScope.mockResolvedValue({ kind: "event_not_found" });
    await expect(getRequestEventFeatures("member")).rejects.toBeInstanceOf(NotFound);
    expect(mocks.getEffectiveEventFeatures).not.toHaveBeenCalled();
  });
});

describe("requireEventFeatureInScope", () => {
  it("answers 404 when the scope's event (e.g. the year's single event) disables the feature", async () => {
    await expect(requireEventFeatureInScope("KitchenManagement", "org-1", "sole-event")).rejects.toBeInstanceOf(
      NotFound,
    );
    expect(mocks.getEffectiveEventFeatures).toHaveBeenCalledWith("org-1", "sole-event");
    expect(mocks.readRequestEventSelection).not.toHaveBeenCalled();
  });

  it("checks only the org's features on the annual path", async () => {
    await expect(requireEventFeatureInScope("ShiftScheduling", "org-1", null)).resolves.toBeUndefined();
    expect(mocks.getEffectiveEventFeatures).toHaveBeenCalledWith("org-1", null);
  });

  it("answers 404 when the org or event no longer resolves", async () => {
    mocks.getEffectiveEventFeatures.mockResolvedValue(null);
    await expect(requireEventFeatureInScope("ShiftScheduling", "org-1", "gone")).rejects.toBeInstanceOf(NotFound);
  });
});
