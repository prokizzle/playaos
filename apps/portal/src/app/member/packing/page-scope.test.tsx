// @vitest-environment jsdom
import type { ReactNode } from "react";

import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

/**
 * ADR-132 scope for the member packing page: the camp layer stays org-wide, and the request's
 * scope year (the selected event's year, or the annual year) binds the year-keyed packing read,
 * never the clock. The feature gate checks the scope's event before any branch. Unrenderable
 * scopes render the member scope notice and read nothing.
 */

interface CapturedActions {
  updateItemStatus: (slug: string, status: string) => Promise<unknown>;
  addCustomItem: unknown;
  deleteCustomItem: unknown;
}

const h = vi.hoisted(() => ({
  mockRequireOrgContext: vi.fn(),
  mockRequireAdminContext: vi.fn(),
  mockGetScope: vi.fn(),
  mockRequireFeature: vi.fn(),
  mockResolved: vi.fn(),
  mockUpdateItemStatus: vi.fn(),
  mockAddCustomItem: vi.fn(),
  mockDeleteCustomItem: vi.fn(),
  mockUnpackEverything: vi.fn(),
  unpackProps: [] as { year: number; actions: { unpackEverything: () => Promise<unknown> } }[],
  listProps: [] as { actions: CapturedActions }[],
  memberEventOptions: { allowEvent: () => true },
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: h.mockRequireOrgContext,
  requireAdminContext: h.mockRequireAdminContext,
}));
vi.mock("@/lib/request-event-scope", () => ({
  getRequestEventScope: h.mockGetScope,
  eventScopeToken: (scope: { kind: string; event?: { id: string }; year: number }) =>
    scope.kind === "event" && scope.event ? scope.event.id : `annual:${scope.year}`,
}));
vi.mock("@/lib/request-event-context", () => ({ MEMBER_EVENT_OPTIONS: h.memberEventOptions }));
vi.mock("@/lib/event-features", () => ({ requireEventFeatureInScope: h.mockRequireFeature }));
vi.mock("@/components/member-scope-unavailable", () => ({
  MemberScopeUnavailable: ({ scope, action }: { scope: { kind: string }; action: string }) => (
    <div role="status">{`${scope.kind} ${action}`}</div>
  ),
}));
vi.mock("@playa-os/portal-data/queries/packing", () => ({
  getResolvedPackingList: h.mockResolved,
  toPortalPackingList: () => ({ categories: [], items: [] }),
}));
vi.mock("@playaos/ui-kit", () => ({ Card: ({ children }: { children?: ReactNode }) => <div>{children}</div> }));
vi.mock("./actions", () => ({
  updateItemStatus: h.mockUpdateItemStatus,
  addCustomItem: h.mockAddCustomItem,
  deleteCustomItem: h.mockDeleteCustomItem,
  unpackEverything: h.mockUnpackEverything,
}));
vi.mock("./unpack-everything-button", () => ({
  UnpackEverythingButton: (props: (typeof h.unpackProps)[number]) => {
    h.unpackProps.push(props);
    return <button type="button">Unpack everything for the next event</button>;
  },
}));
vi.mock("./packing-list", () => ({
  PackingList: (props: { actions: CapturedActions }) => {
    h.listProps.push(props);
    return <div data-testid="packing-list" />;
  },
}));

const { default: MemberPackingPage } = await import("./page");

const CLOCK_YEAR = 2031;
const EVENT_A = eventScopeFixture({ id: "event-a", name: "Main Burn" }, 2027);
const EVENT_B_YEAR = 2028;
const ACTOR = { orgId: "org-1", profileId: "p-1", role: "member" };

describe("member packing page on the request scope", () => {
  it("keys the page root by the scope token, so switching events remounts every form", async () => {
    const keyFor = async (scope: unknown) => {
      h.mockGetScope.mockResolvedValue(scope);
      return ((await MemberPackingPage()) as { key: string | null }).key;
    };

    const keyA = await keyFor(EVENT_A);
    const keyB = await keyFor(eventScopeFixture({ id: "event-b", name: "Other Event" }, 2027));
    const keyAgain = await keyFor(EVENT_A);

    expect(keyA).toBeTruthy();
    expect(keyB).not.toBe(keyA);
    // Revalidating the same scope keeps the key, so drafts survive.
    expect(keyAgain).toBe(keyA);
  });

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(`${CLOCK_YEAR}-06-01T12:00:00Z`));
    for (const mock of [
      h.mockRequireOrgContext,
      h.mockRequireAdminContext,
      h.mockGetScope,
      h.mockRequireFeature,
      h.mockResolved,
      h.mockUpdateItemStatus,
      h.mockAddCustomItem,
      h.mockDeleteCustomItem,
      h.mockUnpackEverything,
    ]) {
      mock.mockReset();
    }
    h.listProps.length = 0;
    h.unpackProps.length = 0;
    h.mockRequireOrgContext.mockResolvedValue({ ...ACTOR, supabaseUserId: "sb-1" });
    h.mockRequireFeature.mockResolvedValue(undefined);
    h.mockResolved.mockResolvedValue([]);
    h.mockUpdateItemStatus.mockResolvedValue({ success: true, data: undefined });
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("scopes with read_member_event and the member options", async () => {
    h.mockGetScope.mockResolvedValue(EVENT_A);

    await MemberPackingPage();

    expect(h.mockGetScope).toHaveBeenCalledWith(ACTOR, "read_member_event", h.memberEventOptions);
    expect(h.mockGetScope.mock.calls[0]?.[2]).toBe(h.memberEventOptions);
  });

  it("binds event A's year to the packing read, never the clock year or event B's", async () => {
    h.mockGetScope.mockResolvedValue(EVENT_A);

    render(await MemberPackingPage());

    expect(h.mockResolved).toHaveBeenCalledWith({
      supabaseUserId: "sb-1",
      orgId: "org-1",
      year: 2027,
      // The shelter filter reads the member's assignment in event A, whose shelters may store no year.
      shelterScope: { kind: "event", eventId: "event-a" },
    });
    for (const year of [CLOCK_YEAR, EVENT_B_YEAR]) {
      expect(h.mockResolved).not.toHaveBeenCalledWith(expect.objectContaining({ year }));
    }
    // Status is per year (playa-0i3qp.11.64): the copy names the year, every event in it, and other camps.
    expect(screen.getByText(/shared across events/).textContent).toBe(
      "Main Burn uses your 2027 packing status. Your packing status covers 2027. Every event that year shares it, and so does any other camp you belong to. The camp list is shared across events.",
    );
  });

  it("checks the Packing feature for the scope's event", async () => {
    h.mockGetScope.mockResolvedValue(EVENT_A);

    await MemberPackingPage();

    expect(h.mockRequireFeature).toHaveBeenCalledWith("Packing", "org-1", "event-a");
  });

  it("binds the rendered token to the status action and passes the custom-item actions through", async () => {
    h.mockGetScope.mockResolvedValue(EVENT_A);

    render(await MemberPackingPage());

    expect(h.listProps).toHaveLength(1);
    const { actions } = h.listProps[0] ?? { actions: undefined };
    await actions?.updateItemStatus("shelter-setup/tent", "packed");
    expect(h.mockUpdateItemStatus).toHaveBeenCalledWith("event-a", "shelter-setup/tent", "packed");
    expect(actions?.addCustomItem).toBe(h.mockAddCustomItem);
    expect(actions?.deleteCustomItem).toBe(h.mockDeleteCustomItem);
  });

  it("binds the annual scope's year under a later clock and checks the feature with no event", async () => {
    h.mockGetScope.mockResolvedValue({ kind: "annual", year: 2026 });

    render(await MemberPackingPage());

    expect(h.mockRequireFeature).toHaveBeenCalledWith("Packing", "org-1", null);
    expect(h.mockResolved).toHaveBeenCalledWith({
      supabaseUserId: "sb-1",
      orgId: "org-1",
      year: 2026,
      shelterScope: { kind: "annual", year: 2026 },
    });
    expect(h.mockResolved).not.toHaveBeenCalledWith(expect.objectContaining({ year: CLOCK_YEAR }));
    expect(screen.getByText(/shared across events/).textContent).toBe(
      "Your packing status covers 2026. Every event that year shares it, and so does any other camp you belong to. The camp list is shared across events.",
    );
    await h.listProps[0]?.actions.updateItemStatus("shelter-setup/tent", "have");
    expect(h.mockUpdateItemStatus).toHaveBeenCalledWith("annual:2026", "shelter-setup/tent", "have");
  });

  it.each([
    ["event", EVENT_A, "event-a", 2027],
    ["annual", { kind: "annual", year: 2026 }, "annual:2026", 2026],
  ] as const)("binds the %s scope's token and year to Unpack everything", async (_kind, scope, token, year) => {
    h.mockGetScope.mockResolvedValue(scope);
    h.mockUnpackEverything.mockResolvedValue({ success: true, data: { unpacked: 1, unplaced: 1, year } });

    render(await MemberPackingPage());

    expect(screen.getByRole("button", { name: "Unpack everything for the next event" })).toBeTruthy();
    expect(h.unpackProps).toHaveLength(1);
    expect(h.unpackProps[0]?.year).toBe(year);
    await h.unpackProps[0]?.actions.unpackEverything();
    expect(h.mockUnpackEverything).toHaveBeenCalledWith(token);
  });

  it("renders the scope notice with no packing read when an event must be chosen", async () => {
    h.mockGetScope.mockResolvedValue({
      kind: "event_required",
      year: 2026,
      candidates: [{ id: "event-a" }, { id: "event-b" }],
    });

    render(await MemberPackingPage());

    expect(h.mockRequireFeature).toHaveBeenCalledWith("Packing", "org-1", null);
    expect(screen.getByRole("status").textContent).toBe("event_required /member/packing");
    expect(h.mockResolved).not.toHaveBeenCalled();
    expect(screen.queryByTestId("packing-list")).toBeNull();
  });

  it.each([{ kind: "event_not_found" }, { kind: "year_required", reason: "no_active_year" }])(
    "hands a $kind scope to the member notice with no packing read",
    async (scope) => {
      h.mockGetScope.mockResolvedValue(scope);

      render(await MemberPackingPage());

      expect(screen.getByRole("status").textContent).toBe(`${scope.kind} /member/packing`);
      expect(h.mockResolved).not.toHaveBeenCalled();
      expect(screen.queryByTestId("packing-list")).toBeNull();
    },
  );
});
