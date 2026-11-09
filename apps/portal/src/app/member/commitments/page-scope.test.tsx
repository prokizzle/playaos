import type { ReactNode } from "react";

import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

/**
 * The commitments page renders the request scope (ADR-132, playa-0i3qp.11.48), the same scope
 * saveMemberCommitments re-resolves on submit. The annual path uses the configured camp year; with
 * none configured it shows the camp-setup notice and loads nothing, never the clock's year. The save
 * is bound to `eventScopeToken(scope)`, so it carries the year the form rendered.
 */

const h = vi.hoisted(() => ({
  requireOrgContext: vi.fn(),
  getScope: vi.fn(),
  definitionScope: vi.fn(() => ({ __scope: true })),
  loadValues: vi.fn(),
  select: vi.fn(),
  defRows: [] as unknown[],
  save: vi.fn(),
  memberEventOptions: { allowEvent: () => true },
  form: vi.fn((_props: { saveAction: unknown }) => <div>commitments-form</div>),
}));

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("@playaos/ui-kit", () => ({ Card: ({ children }: { children?: ReactNode }) => <section>{children}</section> }));
vi.mock("@playa-os/portal-auth/context", () => ({ requireOrgContext: h.requireOrgContext }));
vi.mock("@playa-os/db/schema", () => ({ commitments: { orgId: "orgId", isActive: "isActive", displayName: "name" } }));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => {
      h.select();
      return { from: () => ({ where: () => ({ orderBy: () => Promise.resolve(h.defRows) }) }) };
    },
  },
}));
vi.mock("@playa-os/portal-data/dues/definition-scope", () => ({
  definitionScope: h.definitionScope,
  effectiveDefinitionsByName: (rows: unknown[]) => rows,
}));
// eventScopeToken's rule (an event id or `annual:<year>`); the real one runs in pay-dues/page-scope.test.tsx.
// Importing the real module here would pull in the db schema this file mocks.
vi.mock("@/lib/request-event-scope", () => ({
  getRequestEventScope: h.getScope,
  eventScopeToken: (scope: { kind: string; year: number; event?: { id: string } }) =>
    scope.kind === "event" ? scope.event?.id : `annual:${scope.year}`,
}));
vi.mock("@/lib/request-event-context", () => ({ MEMBER_EVENT_OPTIONS: h.memberEventOptions }));
vi.mock("@/components/event-required-notice", () => ({
  EventRequiredNotice: ({ action }: { action: string }) => <div>{`choose-event:${action}`}</div>,
}));
vi.mock("@/components/commitments/commitments-form", () => ({ CommitmentsForm: h.form }));
vi.mock("./actions", () => ({ saveMemberCommitments: h.save }));
vi.mock("./queries", () => ({ getMemberCommitmentValues: h.loadValues }));

const { default: MemberCommitmentsPage } = await import("./page");

const ACTOR = { orgId: "org-1", profileId: "member-1", role: "member" };

async function render() {
  return renderToStaticMarkup(await MemberCommitmentsPage());
}

beforeEach(() => {
  for (const mock of [h.requireOrgContext, h.getScope, h.loadValues, h.select, h.definitionScope, h.form, h.save]) {
    mock.mockClear();
  }
  h.defRows = [];
  h.requireOrgContext.mockResolvedValue({ ...ACTOR, userId: "member-1" });
  h.loadValues.mockResolvedValue({});
});

afterEach(() => {
  vi.useRealTimers();
});

describe("commitments page scope (playa-0i3qp.11.48)", () => {
  it("with no camp year configured, shows the camp-setup notice and loads nothing", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-01-15T12:00:00Z"));
    h.getScope.mockResolvedValue({ kind: "year_required", reason: "no_active_year" });

    const html = await render();

    expect(html).toContain("Your camp hasn&#x27;t set up this year yet.");
    expect(h.select).not.toHaveBeenCalled();
    expect(h.loadValues).not.toHaveBeenCalled();
    expect(h.getScope).toHaveBeenCalledWith(ACTOR, "read_member_event", h.memberEventOptions);
  });

  it("loads the annual path's configured year, whatever the clock says", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-01-15T12:00:00Z"));
    h.getScope.mockResolvedValue({ kind: "annual", year: 2026 });

    await render();

    expect(h.definitionScope).toHaveBeenCalledWith(expect.anything(), { eventId: undefined, year: 2026 });
    expect(h.loadValues).toHaveBeenCalledWith("org-1", "member-1", 2026, undefined);
  });

  it("loads an event in its comparison year", async () => {
    h.getScope.mockResolvedValue(eventScopeFixture({ id: "event-a" }, 2027));

    await render();

    expect(h.definitionScope).toHaveBeenCalledWith(expect.anything(), { eventId: "event-a", year: 2027 });
    expect(h.loadValues).toHaveBeenCalledWith("org-1", "member-1", 2027, "event-a");
  });

  it("asks the member to choose when the year has several events", async () => {
    h.getScope.mockResolvedValue({ kind: "event_required", year: 2026, candidates: [] });

    expect(await render()).toContain("choose-event:/member/commitments");
    expect(h.loadValues).not.toHaveBeenCalled();
  });

  it.each([
    ["the annual path", { kind: "annual", year: 2026 }, "annual:2026"],
    ["an event", eventScopeFixture({ id: "event-a" }, 2027), "event-a"],
  ])("binds the rendered scope into the save on %s", async (_label, scope, token) => {
    h.getScope.mockResolvedValue(scope);
    h.defRows = [{ id: "c-int", name: "shifts", eventId: null, dataType: "integer", minValue: 0, maxValue: 5 }];

    await render();

    const props = h.form.mock.calls[0]?.[0] as { saveAction: (values: Record<string, number>) => unknown };
    props.saveAction({ "c-int": 1 });
    expect(h.save).toHaveBeenCalledWith(token, { "c-int": 1 });
  });
});
