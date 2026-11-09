import type { ReactNode } from "react";

import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

/**
 * The pay-dues page renders the request scope (ADR-132, playa-0i3qp.11.45), the same scope
 * saveDuesTier re-resolves on submit. The annual path uses the configured camp year; with none
 * configured it shows the camp-setup notice and loads no dues, never the clock's year. The
 * DuesPayments guard checks the event the scope actually loaded, which can be the year's sole event
 * with nothing selected, and the dues save binds the rendered year.
 */

const h = vi.hoisted(() => ({
  requireOrgContext: vi.fn(),
  requireFeature: vi.fn(),
  getScope: vi.fn(),
  loadData: vi.fn(),
  memberEventOptions: { allowEvent: () => true },
  client: vi.fn((_props: { saveDuesTierAction: unknown }) => null),
  saveDuesTier: vi.fn(),
  saveCommitments: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("@playaos/ui-kit", () => ({ Card: ({ children }: { children?: ReactNode }) => <section>{children}</section> }));
vi.mock("@playa-os/portal-auth/context", () => ({ requireOrgContext: h.requireOrgContext }));
vi.mock("@playa-os/portal-data/demo-mode", () => ({ isDemoMode: () => false }));
vi.mock("@/lib/event-features", () => ({ requireEventFeatureInScope: h.requireFeature }));
// The real eventScopeToken binds the save; only the scope lookup is mocked.
vi.mock("@/lib/request-event-scope", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/request-event-scope")>()),
  getRequestEventScope: h.getScope,
}));
vi.mock("@/lib/request-event-context", () => ({ MEMBER_EVENT_OPTIONS: h.memberEventOptions }));
vi.mock("@/components/event-required-notice", () => ({
  EventRequiredNotice: ({ action }: { action: string }) => <div>{`choose-event:${action}`}</div>,
}));
vi.mock("@/app/member/commitments/actions", () => ({ saveMemberCommitments: h.saveCommitments }));
vi.mock("./actions", () => ({ saveDuesTier: h.saveDuesTier }));
vi.mock("./data", () => ({ loadPayDuesData: h.loadData }));
vi.mock("./pay-dues-client", () => ({ PayDuesClient: h.client }));
vi.mock("./sections/checkout-help", () => ({ CheckoutHelp: () => null }));
vi.mock("./sections/dues-cover-card", () => ({ DuesCoverCard: () => null }));
vi.mock("./sections/dues-not-configured", () => ({ DuesNotConfigured: () => null }));
vi.mock("./sections/financial-assistance-card", () => ({ FinancialAssistanceCard: () => null }));
vi.mock("./sections/paid-alert", () => ({ PaidAlert: () => null }));
vi.mock("./sections/partner-note-card", () => ({ PartnerNoteCard: () => null }));
vi.mock("./sections/rv-note-card", () => ({ RvNoteCard: () => null }));
vi.mock("./sections/scholarship-banner", () => ({ ScholarshipBanner: () => null }));

const { default: PayDuesPage } = await import("./page");

const ACTOR = { orgId: "org-1", profileId: "member-1", role: "member" };
const DATA = {
  duesPerks: [],
  sectionFlags: {},
  duesTiers: [],
  scholarshipRow: null,
  hasPaidBaseDues: false,
  hasRV: false,
  blockedTiers: [],
  effectiveSelectedTier: null,
  selectedTier: null,
  widgets: [],
  givebutterAccountId: null,
  minAmount: 0,
  duesConfigured: true,
  commitmentDefs: [],
  memberCommitmentValues: {},
  assistanceEmail: null,
};

async function render() {
  return renderToStaticMarkup(await PayDuesPage({ searchParams: Promise.resolve({}) }));
}

beforeEach(() => {
  for (const mock of [
    h.requireOrgContext,
    h.requireFeature,
    h.getScope,
    h.loadData,
    h.client,
    h.saveDuesTier,
    h.saveCommitments,
  ]) {
    mock.mockReset();
  }
  h.requireOrgContext.mockResolvedValue({ ...ACTOR, userId: "member-1" });
  h.loadData.mockResolvedValue(DATA);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("pay-dues page scope (playa-0i3qp.11.45)", () => {
  it("with no camp year configured, shows the camp-setup notice and loads no dues", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-01-15T12:00:00Z"));
    h.getScope.mockResolvedValue({ kind: "year_required", reason: "no_active_year" });

    const html = await render();

    expect(html).toContain("Your camp hasn&#x27;t set up this year yet.");
    expect(html).not.toContain("2031");
    expect(h.loadData).not.toHaveBeenCalled();
    expect(h.client).not.toHaveBeenCalled();
    expect(h.getScope).toHaveBeenCalledWith(ACTOR, "read_member_event", h.memberEventOptions);
  });

  it("loads the annual path's configured year, whatever the clock says", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-01-15T12:00:00Z"));
    h.getScope.mockResolvedValue({ kind: "annual", year: 2026 });

    const html = await render();

    expect(h.loadData).toHaveBeenCalledWith({ orgId: "org-1", userId: "member-1", year: 2026, eventId: undefined });
    expect(html).toContain("camp 2026");
    expect(h.client).toHaveBeenCalledTimes(1);
  });

  it("loads an event in its comparison year and binds the event's scope token", async () => {
    h.getScope.mockResolvedValue(eventScopeFixture({ id: "event-a", name: "Main Burn" }, 2027));

    const html = await render();

    expect(h.loadData).toHaveBeenCalledWith({ orgId: "org-1", userId: "member-1", year: 2027, eventId: "event-a" });
    expect(html).toContain("Complete your payment for Main Burn");
  });

  it("asks the member to choose when the year has several events", async () => {
    h.getScope.mockResolvedValue({ kind: "event_required", year: 2026, candidates: [] });

    expect(await render()).toContain("choose-event:/member/pay-dues");
    expect(h.loadData).not.toHaveBeenCalled();
  });

  it("404s before any dues load when the year's sole event has DuesPayments off", async () => {
    // Nothing selected: the scope auto-resolves to the configured year's only event.
    h.getScope.mockResolvedValue(eventScopeFixture({ id: "event-a", name: "Main Burn" }, 2027));
    h.requireFeature.mockRejectedValue(new Error("NEXT_NOT_FOUND"));

    await expect(render()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(h.requireFeature).toHaveBeenCalledWith("DuesPayments", "org-1", "event-a");
    expect(h.loadData).not.toHaveBeenCalled();
    expect(h.client).not.toHaveBeenCalled();
  });

  it("checks the org's own DuesPayments on the annual path", async () => {
    h.getScope.mockResolvedValue({ kind: "annual", year: 2026 });

    await render();

    expect(h.requireFeature).toHaveBeenCalledWith("DuesPayments", "org-1", null);
  });

  it.each([
    ["the annual path", { kind: "annual", year: 2026 }, "annual:2026", "annual:2026"],
    ["an event", eventScopeFixture({ id: "event-a", name: "Main Burn" }, 2027), "event-a", "event-a"],
  ])("binds the rendered scope into the saves on %s", async (_label, scope, duesToken, commitmentsToken) => {
    h.getScope.mockResolvedValue(scope);

    await render();

    const props = h.client.mock.calls[0]?.[0] as {
      saveDuesTierAction: (tier: string) => unknown;
      saveCommitmentsAction: (values: Record<string, number>) => unknown;
    };
    props.saveDuesTierAction("base");
    props.saveCommitmentsAction({});
    // Both saves carry the rendered year and re-authorize it through resolveSubmittedDuesScope.
    expect(h.saveDuesTier).toHaveBeenCalledWith(duesToken, "base");
    expect(h.saveCommitments).toHaveBeenCalledWith(commitmentsToken, {});
  });
});
