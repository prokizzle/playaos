import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  context: vi.fn(),
  hasAdminRole: vi.fn(),
  getScope: vi.fn(),
  resolveRendered: vi.fn(),
  definitionScope: vi.fn(),
  attest: vi.fn(),
  selects: [] as { table: unknown; where: unknown }[],
  results: new Map<unknown, unknown[]>(),
  buttonActions: [] as ((memberId: string, addOnId: string, status: "purchased" | "refunded") => unknown)[],
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: mocks.context,
  requireAdminContext: mocks.context,
}));

vi.mock("@playa-os/portal-auth/roles", () => ({ hasAdminRole: mocks.hasAdminRole }));

vi.mock("@/lib/request-event-scope", () => ({
  resolveRenderedEventScope: mocks.resolveRendered,
  eventScopeToken: (scope: { kind: string; year: number; event?: { id: string } }) =>
    scope.kind === "event" ? scope.event?.id : `annual:${scope.year}`,
}));

vi.mock("@playa-os/portal-data/dues/definition-scope", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/portal-data/dues/definition-scope")>(
    "@playa-os/portal-data/dues/definition-scope",
  );
  return { ...actual, definitionScope: mocks.definitionScope };
});

vi.mock("drizzle-orm", () => ({
  and: (...args: unknown[]) => ({ and: args }),
  eq: (column: unknown, value: unknown) => ({ eq: [column, value] }),
  isNull: (column: unknown) => ({ isNull: column }),
  asc: (column: unknown) => column,
}));

vi.mock("@playa-os/db/schema", () => ({
  addOns: { id: "addOns.id", orgId: "addOns.orgId", eventId: "addOns.eventId", year: "addOns.year" },
  memberAddOns: {
    orgId: "memberAddOns.orgId",
    memberId: "memberAddOns.memberId",
    eventId: "memberAddOns.eventId",
    year: "memberAddOns.year",
  },
}));

// Each select chain records its table + where clause and resolves to the table's queued rows,
// whether awaited directly (member selections) or after orderBy (add-on definitions).
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => ({
      from: (table: unknown) => ({
        where: (where: unknown) => {
          mocks.selects.push({ table, where });
          const rows = Promise.resolve(mocks.results.get(table) ?? []);
          return Object.assign(rows, { orderBy: () => rows });
        },
      }),
    }),
  },
}));

vi.mock("./member-add-ons-actions", () => ({ setMemberAddOnAttestation: mocks.attest }));

vi.mock("./member-add-on-attestation-button", () => ({
  MemberAddOnAttestationButton: (props: {
    addOnId: string;
    label: string;
    action: (memberId: string, addOnId: string, status: "purchased" | "refunded") => unknown;
  }) => {
    mocks.buttonActions.push(props.action);
    return <button type="button">{`${props.label} ${props.addOnId}`}</button>;
  },
}));

vi.mock("@/components/event-required-notice", () => ({
  EventRequiredNotice: (props: { year: number; candidates: { id: string }[]; action: string }) => (
    <div data-testid="event-required" data-action={props.action}>
      {`choose ${props.year}: ${props.candidates.map((c) => c.id).join(",")}`}
    </div>
  ),
}));

import { addOns, memberAddOns } from "@playa-os/db/schema";
import { ForbiddenError } from "@playa-os/portal-infra/errors";

import { MemberAddOnsPanel } from "./member-add-ons-panel";

const ORG = "org-1";
const MEMBER = "member-1";
const EVENT_A = { id: "event-a", name: "Event A" };

function addOn(id: string, name: string, eventId: string | null) {
  return { id, name, eventId, displayName: id, isActive: true, countsForTierEligibility: false };
}

/** `getScope` stands in for the page's resolved scope; the panel re-authorizes its token. */
async function renderPanel() {
  const scope = await mocks.getScope();
  if (!mocks.resolveRendered.getMockImplementation()) mocks.resolveRendered.mockResolvedValue(scope);
  render(await MemberAddOnsPanel({ memberId: MEMBER, orgId: ORG, scope }));
}

describe("MemberAddOnsPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.selects.length = 0;
    mocks.results.clear();
    mocks.buttonActions.length = 0;
    mocks.context.mockReset().mockResolvedValue({ orgId: ORG, profileId: "admin-1", role: "admin" });
    mocks.hasAdminRole.mockReset().mockResolvedValue(true);
    mocks.getScope.mockReset();
    mocks.resolveRendered.mockReset();
    mocks.definitionScope.mockReturnValue({ definitionScope: true });
    mocks.attest.mockResolvedValue({ success: true });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("lists event A's own plus reusable add-ons and binds A's token into attestations", async () => {
    mocks.getScope.mockResolvedValue({ kind: "event", event: EVENT_A, year: 2027 });
    mocks.results.set(addOns, [
      addOn("reusable-bikes", "bikes", null),
      addOn("a-bikes", "bikes", "event-a"),
      addOn("reusable-ice", "ice", null),
    ]);
    mocks.results.set(memberAddOns, [{ addOnId: "a-bikes", status: "purchased" }]);

    await renderPanel();

    expect(mocks.resolveRendered).toHaveBeenCalledWith(
      { orgId: ORG, profileId: "admin-1", role: "admin" },
      "event-a",
      "manage",
      { access: "read" },
    );
    expect(mocks.definitionScope).toHaveBeenCalledWith(addOns, { eventId: "event-a", year: 2027 });
    expect(mocks.definitionScope).not.toHaveBeenCalledWith(addOns, expect.objectContaining({ eventId: "event-b" }));
    const defQuery = mocks.selects.find((s) => s.table === addOns);
    expect(defQuery?.where).toEqual({ and: [{ eq: ["addOns.orgId", ORG] }, { definitionScope: true }] });
    const memberQuery = mocks.selects.find((s) => s.table === memberAddOns);
    expect(memberQuery?.where).toEqual({
      and: [
        { eq: ["memberAddOns.orgId", ORG] },
        { eq: ["memberAddOns.memberId", MEMBER] },
        { eq: ["memberAddOns.eventId", "event-a"] },
      ],
    });

    // Event-owned "bikes" wins over the reusable one of the same name.
    expect(screen.getByText("Mark refunded a-bikes")).toBeTruthy();
    expect(screen.queryByText(/reusable-bikes/)).toBeNull();
    expect(screen.getByText("Mark purchased reusable-ice")).toBeTruthy();

    await mocks.buttonActions[0]?.(MEMBER, "a-bikes", "refunded");
    expect(mocks.attest).toHaveBeenCalledWith("event-a", MEMBER, "a-bikes", "refunded");
  });

  it("annual path reads the configured active year from the scope, not the clock", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2028-01-15T12:00:00Z"));
    mocks.getScope.mockResolvedValue({ kind: "annual", year: 2027 });
    mocks.results.set(addOns, [addOn("y-ice", "ice", null)]);

    await renderPanel();

    expect(mocks.definitionScope).toHaveBeenCalledWith(addOns, { eventId: null, year: 2027 });
    const memberQuery = mocks.selects.find((s) => s.table === memberAddOns);
    expect(memberQuery?.where).toEqual({
      and: [
        { eq: ["memberAddOns.orgId", ORG] },
        { eq: ["memberAddOns.memberId", MEMBER] },
        { and: [{ eq: ["memberAddOns.year", 2027] }, { isNull: "memberAddOns.eventId" }] },
      ],
    });
    await mocks.buttonActions[0]?.(MEMBER, "y-ice", "purchased");
    expect(mocks.attest).toHaveBeenCalledWith("annual:2027", MEMBER, "y-ice", "purchased");
  });

  it("renders EventRequiredNotice for an ambiguous year without querying add-ons", async () => {
    mocks.getScope.mockResolvedValue({
      kind: "event_required",
      year: 2027,
      candidates: [{ id: "event-a" }, { id: "event-b" }],
    });

    await renderPanel();

    const notice = screen.getByTestId("event-required");
    expect(notice.textContent).toBe("choose 2027: event-a,event-b");
    expect(notice.getAttribute("data-action")).toBe(`/admin/members/${MEMBER}`);
    expect(mocks.selects).toHaveLength(0);
  });

  it("renders a short notice instead of crashing when no year can be resolved", async () => {
    mocks.getScope.mockResolvedValue({ kind: "year_required", reason: "no_active_year" });

    await renderPanel();

    expect(screen.getByText(/No active camp year/)).toBeTruthy();
    expect(mocks.selects).toHaveLength(0);
  });

  it("renders a short notice for an unavailable selected event", async () => {
    mocks.getScope.mockResolvedValue({ kind: "event_not_found" });

    await renderPanel();

    expect(screen.getByText(/selected event is not available/)).toBeTruthy();
    expect(mocks.selects).toHaveLength(0);
  });

  it("scopes a finance delegate (member role + finance admin role) as an organizer and renders", async () => {
    mocks.context.mockResolvedValue({ orgId: ORG, profileId: "delegate-1", role: "member" });
    mocks.hasAdminRole.mockResolvedValue(true);
    mocks.getScope.mockResolvedValue({ kind: "event", event: EVENT_A, year: 2027 });
    mocks.results.set(addOns, [addOn("a-bikes", "bikes", "event-a")]);

    await renderPanel();

    expect(mocks.hasAdminRole).toHaveBeenCalledWith("finance");
    expect(mocks.resolveRendered).toHaveBeenCalledWith(
      { orgId: ORG, profileId: "delegate-1", role: "admin" },
      "event-a",
      "manage",
      { access: "read" },
    );
    expect(screen.getByText("Mark purchased a-bikes")).toBeTruthy();
  });

  it("keeps a plain member's own role when re-authorizing the page's scope, and reads nothing when refused", async () => {
    mocks.context.mockResolvedValue({ orgId: ORG, profileId: "member-2", role: "member" });
    mocks.hasAdminRole.mockResolvedValue(false);
    mocks.getScope.mockResolvedValue({ kind: "event", event: EVENT_A, year: 2027 });
    mocks.resolveRendered.mockRejectedValue(new ForbiddenError("Event is not available"));

    await renderPanel();

    expect(mocks.resolveRendered).toHaveBeenCalledWith(
      { orgId: ORG, profileId: "member-2", role: "member" },
      "event-a",
      "manage",
      { access: "read" },
    );
    expect(mocks.resolveRendered).not.toHaveBeenCalledWith(
      expect.objectContaining({ role: "admin" }),
      expect.anything(),
      expect.anything(),
      expect.anything(),
    );
    expect(mocks.selects).toHaveLength(0);
    expect(screen.getByText(/selected event is not available/)).toBeTruthy();
  });

  it("shows an unrenderable page scope without resolving any scope itself", async () => {
    mocks.getScope.mockResolvedValue({ kind: "event_not_found" });

    await renderPanel();

    expect(mocks.resolveRendered).not.toHaveBeenCalled();
    expect(mocks.selects).toHaveLength(0);
  });
});
