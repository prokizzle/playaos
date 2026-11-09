// @vitest-environment jsdom
import type { ReactNode } from "react";

import { render, screen } from "@testing-library/react";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

/**
 * Member bikes page on the request scope (ADR-132, playa-0i3qp.11.2.22). High-risk paths:
 * - event A's rentals are A's own or the legacy year A was migrated from, never event B's;
 * - the annual path binds the scope's year with `event_id is null`, never the server clock;
 * - the waiver document and signature are the rendered event's, not any org waiver;
 * - an unrenderable scope reads nothing and shows the member fallback;
 * - the reserve action is bound to the rendered scope token.
 */

type SqlArg = Parameters<PgDialect["sqlToQuery"]>[0];

const h = vi.hoisted(() => ({
  mockRequireOrgContext: vi.fn(),
  mockRequireAdminContext: vi.fn(),
  mockGetScope: vi.fn(),
  mockSelect: vi.fn(),
  mockTypesFindMany: vi.fn(),
  mockDocFindFirst: vi.fn(),
  mockSignatureFindFirst: vi.fn(),
  mockReserveBike: vi.fn(),
  mockFeatureInScope: vi.fn(),
  rentalRows: [] as unknown[],
  rentalWheres: [] as unknown[],
  cardProps: [] as { hasSignedWaiver: boolean; reserve: (bikeTypeId: string) => Promise<unknown> }[],
  memberOptions: { allowEvent: () => true },
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: h.mockRequireAdminContext,
  requireOrgContext: h.mockRequireOrgContext,
}));
vi.mock("@/lib/request-event-scope", () => ({
  getRequestEventScope: h.mockGetScope,
  eventScopeToken: (scope: { kind: string; event?: { id: string }; year?: number }) =>
    scope.kind === "event" ? scope.event?.id : `annual:${scope.year}`,
}));
// The capability guard has its own tests (lib/event-features.test.ts); keep it inert here.
vi.mock("@/lib/event-features", () => ({ requireEventFeatureInScope: h.mockFeatureInScope }));
vi.mock("@/lib/request-event-context", () => ({ MEMBER_EVENT_OPTIONS: h.memberOptions }));
vi.mock("@/components/member-scope-unavailable", () => ({
  MemberScopeUnavailable: ({ scope, action }: { scope: { kind: string }; action: string }) => (
    <p>
      unavailable:{scope.kind}:{action}
    </p>
  ),
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: h.mockSelect,
    query: {
      bikeTypes: { findMany: h.mockTypesFindMany },
      documents: { findFirst: h.mockDocFindFirst },
      documentSignatures: { findFirst: h.mockSignatureFindFirst },
    },
  },
}));
vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
  Card: ({ title, children }: { title?: string; children?: ReactNode }) => (
    <section aria-label={title}>{children}</section>
  ),
}));
vi.mock("./actions", () => ({ reserveBike: h.mockReserveBike }));
vi.mock("./bike-type-card", () => ({
  BikeTypeCard: (props: { hasSignedWaiver: boolean; reserve: (bikeTypeId: string) => Promise<unknown> }) => {
    h.cardProps.push(props);
    return null;
  },
}));

const { default: MemberBikesPage } = await import("./page");

const ACTOR = { orgId: "org-1", profileId: "member-1", role: "member" };
const EVENT_A = eventScopeFixture({ id: "event-a", name: "Main Burn" }, 2026);

function rentalChain() {
  const chain = {
    from: vi.fn(() => chain),
    leftJoin: vi.fn(() => chain),
    where: vi.fn((condition: unknown) => {
      h.rentalWheres.push(condition);
      return chain;
    }),
    limit: vi.fn(() => Promise.resolve(h.rentalRows)),
  };
  return chain;
}

function toQuery(condition: unknown, what: string) {
  if (!condition) throw new Error(`${what} was never filtered`);
  return new PgDialect().sqlToQuery(condition as SqlArg);
}

function docWhere() {
  return toQuery(h.mockDocFindFirst.mock.calls[0]?.[0]?.where, "documents");
}

function signatureWhere() {
  return toQuery(h.mockSignatureFindFirst.mock.calls[0]?.[0]?.where, "document_signatures");
}

function expectNoReads() {
  expect(h.mockSelect).not.toHaveBeenCalled();
  expect(h.mockTypesFindMany).not.toHaveBeenCalled();
  expect(h.mockDocFindFirst).not.toHaveBeenCalled();
  expect(h.mockSignatureFindFirst).not.toHaveBeenCalled();
}

beforeEach(() => {
  for (const mock of [
    h.mockRequireOrgContext,
    h.mockRequireAdminContext,
    h.mockGetScope,
    h.mockSelect,
    h.mockTypesFindMany,
    h.mockDocFindFirst,
    h.mockSignatureFindFirst,
    h.mockReserveBike,
    h.mockFeatureInScope,
  ]) {
    mock.mockReset();
  }
  h.rentalRows = [];
  h.rentalWheres.length = 0;
  h.cardProps.length = 0;
  h.mockRequireOrgContext.mockResolvedValue(ACTOR);
  h.mockGetScope.mockResolvedValue(EVENT_A);
  h.mockSelect.mockImplementation(() => rentalChain());
  h.mockTypesFindMany.mockResolvedValue([
    { id: "type-1", name: "Cruiser", description: null, dailyRate: "0", depositAmount: "50" },
  ]);
  h.mockDocFindFirst.mockResolvedValue({ id: "waiver-a" });
  h.mockSignatureFindFirst.mockResolvedValue(undefined);
  h.mockReserveBike.mockResolvedValue({ success: true, data: undefined });
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("member bikes page scope", () => {
  it("keys the page root by the scope token, so switching events remounts every form", async () => {
    const keyFor = async (scope: unknown) => {
      h.mockGetScope.mockResolvedValue(scope);
      return ((await MemberBikesPage()) as { key: string | null }).key;
    };

    const keyA = await keyFor(EVENT_A);
    const keyB = await keyFor(eventScopeFixture({ id: "event-b", name: "Other Event" }, 2026));
    const keyAgain = await keyFor(EVENT_A);

    expect(keyA).toBeTruthy();
    expect(keyB).not.toBe(keyA);
    // Revalidating the same scope keeps the key, so drafts survive.
    expect(keyAgain).toBe(keyA);
  });

  it("reads event A's rentals: its own or A's legacy camp year, carrying A and the org, never B", async () => {
    render(await MemberBikesPage());

    expect(h.mockGetScope).toHaveBeenCalledWith(ACTOR, "read_member_event", h.memberOptions);
    const { sql, params } = toQuery(h.rentalWheres[0], "bike_rentals");
    expect(sql).toContain('"bike_rentals"."member_id" = $');
    expect(sql).toContain('"bike_rentals"."org_id" = $');
    expect(sql).toMatch(/"bike_rentals"\."event_id" = \$\d+ or \("bike_rentals"\."event_id" is null and exists \(/);
    expect(sql).toMatch(/lcy\.org_id = \$\d+ and lcy\.event_id = \$\d+ and lcy\.source_year = "bike_rentals"\."year"/);
    expect(params).toEqual(expect.arrayContaining(["org-1", "member-1", "event-a"]));
    expect(params.filter((p) => p === "event-a")).toHaveLength(2);
    expect(params).not.toContain("event-b");
    // The event path binds no year directly: legacy rows come only through A's provenance row.
    expect(params).not.toContain(2026);
  });

  it("binds the reserve action to the rendered event token", async () => {
    render(await MemberBikesPage());

    expect(h.cardProps).toHaveLength(1);
    await h.cardProps[0]?.reserve("type-1");
    expect(h.mockReserveBike).toHaveBeenCalledWith("event-a", "type-1");
  });

  it("scopes the waiver document and the signature to event A", async () => {
    h.mockSignatureFindFirst.mockResolvedValue({ id: "sig-1" });

    render(await MemberBikesPage());

    const doc = docWhere();
    expect(doc.sql).toContain('"documents"."event_id" = $');
    expect(doc.sql).toContain('"documents"."org_id" = $');
    expect(doc.sql).not.toContain('"documents"."year"');
    expect(doc.params).toEqual(expect.arrayContaining(["bike_waiver", "org-1", "event-a"]));
    expect(doc.params).not.toContain(2026);

    const signature = signatureWhere();
    expect(signature.sql).toContain('"document_signatures"."event_id" = $');
    expect(signature.sql).toContain('"document_signatures"."org_id" = $');
    expect(signature.params).toEqual(expect.arrayContaining(["waiver-a", "member-1", "org-1", "event-a"]));
    expect(h.cardProps[0]?.hasSignedWaiver).toBe(true);
  });

  it("binds the annual scope's year, not the clock, and only event-less rentals and waivers", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-06-01T12:00:00Z"));
    h.mockGetScope.mockResolvedValue({ kind: "annual", year: 2026 });

    render(await MemberBikesPage());

    const rentals = toQuery(h.rentalWheres[0], "bike_rentals");
    expect(rentals.sql).toContain('("bike_rentals"."event_id" is null and "bike_rentals"."year" = $');
    expect(rentals.params).toContain(2026);
    expect(rentals.params).not.toContain(2031);

    const doc = docWhere();
    expect(doc.sql).toContain('"documents"."event_id" is null');
    expect(doc.sql).toMatch(/"documents"\."year" = \$\d+/);
    expect(doc.params).toContain(2026);
    expect(doc.params).not.toContain(2031);

    const signature = signatureWhere();
    expect(signature.sql).toContain('"document_signatures"."event_id" is null');

    await h.cardProps[0]?.reserve("type-1");
    expect(h.mockReserveBike).toHaveBeenCalledWith("annual:2026", "type-1");
  });

  it("shows the waiver as unsigned and skips the signature read when the scope has no waiver", async () => {
    h.mockDocFindFirst.mockResolvedValue(undefined);

    render(await MemberBikesPage());

    expect(h.mockSignatureFindFirst).not.toHaveBeenCalled();
    expect(h.cardProps[0]?.hasSignedWaiver).toBe(false);
  });

  it("renders the event picker notice and reads nothing when the year has several events", async () => {
    h.mockGetScope.mockResolvedValue({ kind: "event_required", year: 2026, candidates: [] });

    render(await MemberBikesPage());

    expect(screen.getByText("unavailable:event_required:/member/bikes")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Bike Rentals");
    expectNoReads();
  });

  it("hands an unknown event to the fallback (which 404s) and reads nothing", async () => {
    h.mockGetScope.mockResolvedValue({ kind: "event_not_found" });

    render(await MemberBikesPage());

    expect(screen.getByText("unavailable:event_not_found:/member/bikes")).toBeTruthy();
    expectNoReads();
  });

  it("shows the year-required fallback and reads nothing when the camp has no year", async () => {
    h.mockGetScope.mockResolvedValue({ kind: "year_required", reason: "no_active_year" });

    render(await MemberBikesPage());

    expect(screen.getByText("unavailable:year_required:/member/bikes")).toBeTruthy();
    expectNoReads();
  });

  it("checks BikeRentals for the rendered event (playa-0i3qp.11.21)", async () => {
    render(await MemberBikesPage());
    expect(h.mockFeatureInScope).toHaveBeenCalledWith("BikeRentals", ACTOR.orgId, "event-a");
  });

  it("answers 404 and reads nothing when BikeRentals is off", async () => {
    h.mockFeatureInScope.mockRejectedValue(new Error("NEXT_NOT_FOUND"));
    await expect(MemberBikesPage()).rejects.toThrow("NEXT_NOT_FOUND");
    expectNoReads();
  });
});
