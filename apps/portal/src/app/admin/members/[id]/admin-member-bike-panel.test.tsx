// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type ToggleAction = (memberId: string, wants: boolean, type: "ebike" | "pedal" | null) => unknown;

const mocks = vi.hoisted(() => ({
  context: vi.fn(),
  getScope: vi.fn(),
  rendered: vi.fn(),
  action: vi.fn(),
  selects: [] as { table: unknown; where: unknown }[],
  rows: [] as unknown[],
  toggleActions: [] as ToggleAction[],
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mocks.context,
  requireOrgContext: mocks.context,
}));

vi.mock("@/lib/request-event-scope", () => ({
  resolveRenderedEventScope: mocks.rendered,
  eventScopeToken: (scope: { kind: string; year: number; event?: { id: string } }) =>
    scope.kind === "event" ? scope.event?.id : `annual:${scope.year}`,
}));

// Each select records the table it reads and its WHERE, then resolves the queued rows.
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => {
      const entry: { table: unknown; where: unknown } = { table: undefined, where: undefined };
      mocks.selects.push(entry);
      const chain = {
        from: (table: unknown) => {
          entry.table = table;
          return chain;
        },
        leftJoin: () => chain,
        where: (where: unknown) => {
          entry.where = where;
          return chain;
        },
        limit: () => Promise.resolve(mocks.rows),
      };
      return chain;
    },
  },
}));

vi.mock("../actions", () => ({ setBikeInterest: mocks.action }));

vi.mock("./bike-interest-toggle", () => ({
  BikeInterestToggle: (props: {
    memberId: string;
    wantsBikeRental: boolean;
    bikeTypePreference: string | null;
    action: ToggleAction;
  }) => {
    mocks.toggleActions.push(props.action);
    return (
      <div
        data-testid="toggle"
        data-member-id={props.memberId}
        data-wants-bike-rental={String(props.wantsBikeRental)}
        data-bike-type-preference={String(props.bikeTypePreference)}
      />
    );
  },
}));

vi.mock("@/components/event-required-notice", () => ({
  EventRequiredNotice: (props: { year: number; candidates: { id: string }[]; action: string }) => (
    <div data-testid="event-required" data-action={props.action}>
      {`choose ${props.year}: ${props.candidates.map((c) => c.id).join(",")}`}
    </div>
  ),
}));

import { eventParticipations, memberCampYears } from "@playa-os/db/schema";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

import { AdminMemberBikePanel } from "./admin-member-bike-panel";

const dialect = new PgDialect();
const ORG = "org-1";
const MEMBER = "member-1";
const ADMIN = { orgId: ORG, profileId: "admin-1", role: "admin" };
const EVENT_A = eventScopeFixture({ id: "event-a", name: "Event A" }, 2026);
const OLD = "2026-03-01T00:00:00.000Z";
const NEW = "2026-06-01T00:00:00.000Z";

function eventRow(overrides: Record<string, unknown> = {}) {
  return {
    wantsBikeRental: true,
    bikeTypePreference: "ebike",
    detailsUpdatedAt: NEW,
    yearWantsBikeRental: false,
    yearBikeTypePreference: null,
    yearUpdatedAt: OLD,
    mainEventId: null,
    ...overrides,
  };
}

/** `getScope` stands in for the page's resolved scope; the panel re-authorizes its token. */
async function renderPanel() {
  const scope = await mocks.getScope();
  mocks.rendered.mockResolvedValue(scope);
  render(await AdminMemberBikePanel({ memberId: MEMBER, scope }));
}

/** The toggle's props as rendered, read into a plain object so assertions compare values. */
function toggle() {
  const { memberId, wantsBikeRental, bikeTypePreference } = screen.getByTestId("toggle").dataset;
  return { memberId, wantsBikeRental, bikeTypePreference };
}

describe("AdminMemberBikePanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.selects.length = 0;
    mocks.rows = [];
    mocks.toggleActions.length = 0;
    mocks.context.mockReset().mockResolvedValue(ADMIN);
    mocks.getScope.mockReset();
    mocks.rendered.mockReset();
    mocks.action.mockReset().mockResolvedValue({ success: true });
  });

  afterEach(() => {
    cleanup();
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("shows event A's camp_participation_details answer, not member_camp_years, and binds A's token", async () => {
    mocks.getScope.mockResolvedValue(EVENT_A);
    // A newer annual "no" must not override A's own answer when A is not the year's main event.
    mocks.rows = [eventRow({ yearUpdatedAt: "2026-12-01T00:00:00.000Z" })];

    await renderPanel();

    expect(mocks.rendered).toHaveBeenCalledWith(ADMIN, "event-a", "manage", { access: "read" });
    expect(mocks.selects.map((s) => s.table)).toEqual([eventParticipations]);
    expect(dialect.sqlToQuery(mocks.selects[0]?.where as SQL).params).toEqual([ORG, "event-a", MEMBER]);
    expect(toggle()).toMatchObject({ memberId: MEMBER, wantsBikeRental: "true", bikeTypePreference: "ebike" });
    expect(screen.getByText("For Event A")).toBeTruthy();

    await mocks.toggleActions[0]?.(MEMBER, false, null);
    expect(mocks.action).toHaveBeenCalledWith("event-a", MEMBER, false, null);
  });

  it("falls back to the annual answer on the year's main event when its details have none", async () => {
    mocks.getScope.mockResolvedValue(EVENT_A);
    mocks.rows = [
      eventRow({
        mainEventId: "event-a",
        wantsBikeRental: null,
        bikeTypePreference: null,
        yearWantsBikeRental: true,
        yearBikeTypePreference: "pedal",
      }),
    ];

    await renderPanel();

    expect(toggle()).toMatchObject({ wantsBikeRental: "true", bikeTypePreference: "pedal" });
  });

  it("shows a non-participant as not participating in the event, with no toggle", async () => {
    mocks.getScope.mockResolvedValue(EVENT_A);

    await renderPanel();

    expect(screen.getByText("Not participating in Event A.")).toBeTruthy();
    expect(screen.queryByTestId("toggle")).toBeNull();
  });

  it("renders the choose-an-event notice for event_required, reading no bike interest", async () => {
    mocks.getScope.mockResolvedValue({
      kind: "event_required",
      year: 2026,
      candidates: [{ id: "event-a" }, { id: "event-b" }],
    });

    await renderPanel();

    const notice = screen.getByTestId("event-required");
    expect(notice.dataset.action).toBe(`/admin/members/${MEMBER}`);
    expect(notice.textContent).toBe("choose 2026: event-a,event-b");
    expect(mocks.selects).toEqual([]);
    expect(screen.queryByTestId("toggle")).toBeNull();
  });

  it("explains an unavailable event instead of reading or offering a save", async () => {
    mocks.getScope.mockResolvedValue({ kind: "event_not_found" });

    await renderPanel();

    expect(screen.getByText(/selected event is not available/)).toBeTruthy();
    expect(mocks.selects).toEqual([]);
    expect(screen.queryByTestId("toggle")).toBeNull();
  });

  it("reads the rendered annual year, not the clock year, and binds annual:<year>", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-01-15T12:00:00Z"));
    mocks.getScope.mockResolvedValue({ kind: "annual", year: 2026 });
    mocks.rows = [{ wantsBikeRental: true, bikeTypePreference: "pedal" }];

    await renderPanel();

    expect(mocks.selects.map((s) => s.table)).toEqual([memberCampYears]);
    expect(dialect.sqlToQuery(mocks.selects[0]?.where as SQL).params).toEqual([ORG, MEMBER, 2026]);
    expect(toggle()).toMatchObject({ wantsBikeRental: "true", bikeTypePreference: "pedal" });
    expect(screen.getByText("For 2026")).toBeTruthy();

    await mocks.toggleActions[0]?.(MEMBER, true, "ebike");
    expect(mocks.action).toHaveBeenCalledWith("annual:2026", MEMBER, true, "ebike");
  });

  it("defaults to false/null when the member has no annual row yet", async () => {
    mocks.getScope.mockResolvedValue({ kind: "annual", year: 2026 });

    await renderPanel();

    expect(toggle()).toMatchObject({ wantsBikeRental: "false", bikeTypePreference: "null" });
  });

  it("sanitizes an unexpected stored bikeTypePreference value to null instead of passing it through", async () => {
    mocks.getScope.mockResolvedValue({ kind: "annual", year: 2026 });
    mocks.rows = [{ wantsBikeRental: true, bikeTypePreference: "moped" }];

    await renderPanel();

    expect(toggle().bikeTypePreference).toBe("null");
  });

  it("scopes a delegated admin (role member) as an organizer for the manage scope", async () => {
    mocks.context.mockResolvedValue({ orgId: ORG, profileId: "delegate-1", role: "member" });
    mocks.getScope.mockResolvedValue({ kind: "annual", year: 2026 });

    await renderPanel();

    expect(mocks.rendered).toHaveBeenCalledWith(
      { orgId: ORG, profileId: "delegate-1", role: "admin" },
      "annual:2026",
      "manage",
      { access: "read" },
    );
  });
});
