import type { ReactNode } from "react";

import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

/**
 * The pay-rv-fees page renders the request scope (ADR-132, playa-0i3qp.11.63), like pay-dues. RV
 * ownership, payment and amperage come from the gates readiness input in that scope, and the RV
 * widget from the scope's own widgets. With no camp year configured it shows the camp-setup notice
 * and reads nothing, never the clock's year.
 */

const h = vi.hoisted(() => ({
  requireOrgContext: vi.fn(),
  requireFeature: vi.fn(),
  getScope: vi.fn(),
  getOrgName: vi.fn(),
  gateInput: vi.fn(),
  loadWidgets: vi.fn(),
  memberEventOptions: { allowEvent: () => true },
  widget: vi.fn((_props: { widgetId: string; accountId: string | null }) => null),
}));

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("@playaos/ui-kit", () => ({
  Card: ({ children, title }: { children?: ReactNode; title?: string }) => (
    <section>
      {title ? <h2>{title}</h2> : null}
      {children}
    </section>
  ),
}));
vi.mock("@playa-os/portal-auth/context", () => ({ requireOrgContext: h.requireOrgContext }));
vi.mock("@playa-os/portal-data/config/org-branding", () => ({ getOrgName: h.getOrgName }));
vi.mock("@playa-os/portal-data/demo-mode", () => ({ isDemoMode: () => false }));
vi.mock("@playa-os/portal-data/gates/server", () => ({ fetchGateCheckInput: h.gateInput }));
vi.mock("@/lib/event-features", () => ({ requireEventFeatureInScope: h.requireFeature }));
// The real eventScopeToken keys the widget; only the scope lookup is mocked.
vi.mock("@/lib/request-event-scope", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/request-event-scope")>()),
  getRequestEventScope: h.getScope,
}));
vi.mock("@/lib/request-event-context", () => ({ MEMBER_EVENT_OPTIONS: h.memberEventOptions }));
vi.mock("@/components/event-required-notice", () => ({
  EventRequiredNotice: ({ action }: { action: string }) => <div>{`choose-event:${action}`}</div>,
}));
vi.mock("@/components/payments/givebutter-widget", () => ({
  GivebutterWidget: (props: { widgetId: string; accountId: string | null }) => h.widget(props),
}));
vi.mock("./queries", () => ({ loadRvFeeWidgets: h.loadWidgets }));

const { default: PayRvFeesPage } = await import("./page");

const ACTOR = { orgId: "org-1", profileId: "member-1", role: "member" };
const RV_WIDGET = {
  id: "w-1",
  category: "rv_addon",
  tier_key: "30",
  widget_id: "rv30widget",
  label: null,
  is_active: true,
  year: 2027,
};

async function render() {
  return renderToStaticMarkup(await PayRvFeesPage());
}

beforeEach(() => {
  for (const mock of [
    h.requireOrgContext,
    h.requireFeature,
    h.getScope,
    h.getOrgName,
    h.gateInput,
    h.loadWidgets,
    h.widget,
  ]) {
    mock.mockReset();
  }
  h.requireOrgContext.mockResolvedValue({ ...ACTOR, userId: "member-1" });
  h.getOrgName.mockResolvedValue("Waffle Camp");
  h.gateInput.mockResolvedValue({ ownsRvShelter: true, hasPaidRvDues: false, rvAmperage: 30 });
  h.loadWidgets.mockResolvedValue({ widgets: [RV_WIDGET], givebutterAccountId: "acct-1" });
  h.widget.mockReturnValue(null);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("pay-rv-fees page scope (playa-0i3qp.11.63)", () => {
  it("reads an event's RV state and widgets in the event's scope", async () => {
    h.getScope.mockResolvedValue(eventScopeFixture({ id: "event-a", name: "Main Burn" }, 2027));

    const html = await render();

    const readScope = { kind: "event", eventId: "event-a", year: 2027 };
    expect(h.gateInput).toHaveBeenCalledWith("member-1", "org-1", readScope);
    expect(h.loadWidgets).toHaveBeenCalledWith("org-1", readScope);
    expect(html).toContain("Pay your RV/trailer hookup fee for Waffle Camp Main Burn");
    expect(h.widget).toHaveBeenCalledWith({ widgetId: "rv30widget", accountId: "acct-1" });
  });

  it("reads the annual path's configured year, whatever the clock says", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-01-15T12:00:00Z"));
    h.getScope.mockResolvedValue({ kind: "annual", year: 2026 });

    const html = await render();

    const readScope = { kind: "annual", year: 2026 };
    expect(h.gateInput).toHaveBeenCalledWith("member-1", "org-1", readScope);
    expect(h.loadWidgets).toHaveBeenCalledWith("org-1", readScope);
    expect(html).toContain("Waffle Camp 2026");
    expect(html).not.toContain("2031");
  });

  it("shows the paid state and no checkout once the RV fee is paid", async () => {
    h.getScope.mockResolvedValue({ kind: "annual", year: 2026 });
    h.gateInput.mockResolvedValue({ ownsRvShelter: true, hasPaidRvDues: true, rvAmperage: 30 });

    const html = await render();

    expect(html).toContain("alert-success");
    expect(html).not.toContain("Your RV Setup");
    expect(h.widget).not.toHaveBeenCalled();
  });

  it("offers no RV checkout to a member who does not own an RV shelter", async () => {
    h.getScope.mockResolvedValue(eventScopeFixture({ id: "event-a" }, 2027));
    h.gateInput.mockResolvedValue({ ownsRvShelter: false, hasPaidRvDues: false, rvAmperage: null });

    await render();

    expect(h.widget).not.toHaveBeenCalled();
  });

  it("with no camp year configured, shows the camp-setup notice and reads nothing", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-01-15T12:00:00Z"));
    h.getScope.mockResolvedValue({ kind: "year_required", reason: "no_active_year" });

    const html = await render();

    expect(html).toContain("Your camp hasn&#x27;t set up this year yet.");
    expect(html).not.toContain("2031");
    expect(h.gateInput).not.toHaveBeenCalled();
    expect(h.loadWidgets).not.toHaveBeenCalled();
    expect(h.getScope).toHaveBeenCalledWith(ACTOR, "read_member_event", h.memberEventOptions);
  });

  it("asks the member to choose when the year has several events", async () => {
    h.getScope.mockResolvedValue({ kind: "event_required", year: 2026, candidates: [] });

    expect(await render()).toContain("choose-event:/member/pay-rv-fees");
    expect(h.gateInput).not.toHaveBeenCalled();
    expect(h.loadWidgets).not.toHaveBeenCalled();
  });

  it("404s before any RV read when the year's sole event has ShelterManagement off", async () => {
    h.getScope.mockResolvedValue(eventScopeFixture({ id: "event-a" }, 2027));
    h.requireFeature.mockRejectedValue(new Error("NEXT_NOT_FOUND"));

    await expect(render()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(h.requireFeature).toHaveBeenCalledWith("ShelterManagement", "org-1", "event-a");
    expect(h.gateInput).not.toHaveBeenCalled();
    expect(h.loadWidgets).not.toHaveBeenCalled();
  });

  it("checks the org's own ShelterManagement on the annual path", async () => {
    h.getScope.mockResolvedValue({ kind: "annual", year: 2026 });

    await render();

    expect(h.requireFeature).toHaveBeenCalledWith("ShelterManagement", "org-1", null);
  });
});
