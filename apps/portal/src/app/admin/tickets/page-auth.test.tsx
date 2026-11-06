import type { ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockGetScope, mockLoadRows, mockNotFound, mockGuard, mockHasAdminRole, mockRedirect } =
  vi.hoisted(() => ({
    mockRequireAdminContext: vi.fn(),
    mockHasAdminRole: vi.fn(),
    mockRedirect: vi.fn((path: string) => {
      throw new Error(`NEXT_REDIRECT ${path}`);
    }),
    mockGuard: vi.fn(),
    mockGetScope: vi.fn(),
    mockLoadRows: vi.fn(),
    mockNotFound: vi.fn(() => {
      throw new Error("NEXT_NOT_FOUND");
    }),
  }));

// The capability guard has its own tests (lib/event-features.test.ts); here we check its scope.
vi.mock("@/lib/event-features", () => ({ requireEventFeatureInScope: mockGuard }));
vi.mock("next/navigation", () => ({ notFound: mockNotFound, redirect: mockRedirect }));
vi.mock("@playa-os/portal-auth/roles", () => ({ hasAdminRole: mockHasAdminRole }));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mockRequireAdminContext,
}));

vi.mock("@/lib/request-event-scope", () => ({
  getRequestEventScope: mockGetScope,
  eventScopeToken: (scope: { kind: string; year: number; event?: { id: string } }) =>
    scope.kind === "event" ? scope.event?.id : `annual:${scope.year}`,
}));

vi.mock("./ticket-rows", () => ({ loadTicketRows: mockLoadRows }));

// The action is only bound into the select; gate tests never call it.
vi.mock("./actions", () => ({ updateTicketStatus: vi.fn() }));

vi.mock("@/components/event-required-notice", () => ({
  EventRequiredNotice: (props: { year: number; candidates: unknown[] }) => ({
    props: { children: `EventRequiredNotice ${props.year} ${props.candidates.length}` },
  }),
}));

vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children }: { children?: ReactNode }) => children ?? null,
  Card: ({ children }: { children?: ReactNode }) => children ?? null,
  PageHeader: () => null,
  StatCard: () => null,
}));

// Keep the bound props visible in the rendered tree so tests can read the scope token.
vi.mock("./ticket-status-select", () => ({
  TicketStatusSelect: (props: Record<string, unknown>) => ({ props: { ...props, children: null } }),
}));

const { default: AdminTicketsPage, TicketsContent } = await import("./page");

/** Walk JSX tree collecting all text content from string/number leaves. */
function collectText(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(" ");
  if (typeof node === "object") {
    const el = node as { props?: { children?: unknown } };
    return collectText(el.props?.children);
  }
  return "";
}

/** Render a tree, expanding function components (server components are plain async functions here). */
async function render(node: unknown): Promise<unknown> {
  if (node == null || typeof node !== "object") return node;
  if (Array.isArray(node)) return Promise.all(node.map(render));
  const el = node as { type?: unknown; props?: Record<string, unknown> };
  if (typeof el.type === "function") return render(await (el.type as (p: unknown) => unknown)(el.props ?? {}));
  if (!el.props) return node;
  return { ...el, props: { ...el.props, children: await render(el.props.children) } };
}

/** Collect every props object in a rendered tree whose `scope` is set (the bound select). */
function boundScopes(node: unknown): unknown[] {
  if (node == null || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap(boundScopes);
  const el = node as { props?: Record<string, unknown> };
  const own = el.props && "scope" in el.props && "userId" in el.props ? [el.props.scope] : [];
  return [...own, ...boundScopes(el.props?.children)];
}

/** `key`s of the editor elements in the raw (unrendered) tree, where React reads them. */
function editorKeys(node: unknown, editor: unknown): unknown[] {
  if (node == null || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap((child) => editorKeys(child, editor));
  const el = node as { type?: unknown; key?: unknown; props?: { children?: unknown } };
  return [...(el.type === editor ? [el.key] : []), ...editorKeys(el.props?.children, editor)];
}

const actor = { orgId: "org-1", profileId: "admin-1", role: "admin" };
const eventA = { id: "event-a", name: "First 2030", slug: "first-2030", startDate: "2030-06-01", endDate: null };
const member = (overrides: Record<string, unknown> = {}) => ({
  id: "member-1",
  name: "Ada",
  email: "ada@example.com",
  ticket_status: "need_ticket",
  ticket_confirmation_number: null,
  ...overrides,
});

describe("admin tickets page scope (ADR-132)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ ...actor, email: "admin@example.com" });
    mockGetScope.mockResolvedValue({ kind: "annual", year: 2030 });
    mockGuard.mockResolvedValue(undefined);
    mockHasAdminRole.mockResolvedValue(true);
  });

  it("guards on the year's single event the content reads, not the org's own features", async () => {
    mockGetScope.mockResolvedValue({ kind: "event", event: eventA, year: 2030 });
    await AdminTicketsPage({ searchParams: Promise.resolve({}) });
    expect(mockGuard).toHaveBeenCalledWith("ShelterManagement", actor.orgId, eventA.id);
  });

  it("guards on the org's own features on the annual path", async () => {
    await AdminTicketsPage({ searchParams: Promise.resolve({}) });
    expect(mockGuard).toHaveBeenCalledWith("ShelterManagement", actor.orgId, null);
  });

  it("answers 404 when the guard rejects, before rendering any content", async () => {
    mockGetScope.mockResolvedValue({ kind: "event", event: eventA, year: 2030 });
    mockGuard.mockRejectedValue(new Error("NEXT_NOT_FOUND"));
    await expect(AdminTicketsPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mockLoadRows).not.toHaveBeenCalled();
  });

  it("gates entry with requireAdminContext and passes the actor into the content", async () => {
    const tree = (await AdminTicketsPage({ searchParams: Promise.resolve({}) })) as {
      props: { children: { props: { actor: unknown } } };
    };
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
    expect(tree.props.children.props.actor).toEqual(actor);
  });

  it("scopes a verified operations delegate as an organizer for the manage scope", async () => {
    mockRequireAdminContext.mockResolvedValue({ ...actor, profileId: "delegate-1", role: "member" });
    const tree = (await AdminTicketsPage({ searchParams: Promise.resolve({}) })) as {
      props: { children: { props: { actor: unknown } } };
    };
    const elevated = { ...actor, profileId: "delegate-1", role: "admin" };
    expect(mockHasAdminRole).toHaveBeenCalledWith("operations");
    expect(mockGetScope).toHaveBeenCalledWith(elevated, "manage");
    expect(tree.props.children.props.actor).toEqual(elevated);
  });

  it("redirects a caller without the operations role before resolving any scope", async () => {
    mockRequireAdminContext.mockResolvedValue({ ...actor, profileId: "delegate-1", role: "member" });
    mockHasAdminRole.mockResolvedValue(false);
    await expect(AdminTicketsPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("NEXT_REDIRECT /admin");
    expect(mockGetScope).not.toHaveBeenCalled();
  });

  it("renders EventRequiredNotice for an ambiguous year without loading any rows", async () => {
    mockGetScope.mockResolvedValue({
      kind: "event_required",
      year: 2030,
      candidates: [eventA, { ...eventA, id: "b" }],
    });
    const tree = await render(await TicketsContent({ actor, searchParams: {} }));
    expect(collectText(tree)).toContain("EventRequiredNotice 2030 2");
    expect(mockGetScope).toHaveBeenCalledWith(actor, "manage");
    expect(mockLoadRows).not.toHaveBeenCalled();
  });

  it("renders the no-active-year empty state when no year is configured", async () => {
    mockGetScope.mockResolvedValue({ kind: "year_required", reason: "no_active_year" });
    const tree = await render(await TicketsContent({ actor, searchParams: {} }));
    expect(collectText(tree)).toContain("No active camp year");
    expect(mockLoadRows).not.toHaveBeenCalled();
  });

  it("404s an explicit event the admin cannot use", async () => {
    mockGetScope.mockResolvedValue({ kind: "event_not_found" });
    await expect(render(await TicketsContent({ actor, searchParams: {} }))).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("loads the selected event's rows, binds its token and labels the gap as confirmed attendees", async () => {
    const scope = { kind: "event", event: eventA, year: 2030 };
    mockGetScope.mockResolvedValue(scope);
    mockLoadRows.mockResolvedValue({
      members: [member({ participation: { status: "pending", attendance: "undecided" } })],
      gapCount: 0,
    });
    const tree = await render(await TicketsContent({ actor, searchParams: { status: "need_ticket" } }));
    expect(mockLoadRows).toHaveBeenCalledWith("org-1", scope, { status: "need_ticket" });
    expect(boundScopes(tree)).toEqual(["event-a"]);
    const text = collectText(tree);
    expect(text).toContain("pending");
    expect(text).toContain("undecided");
    expect(text).not.toContain("without tickets");

    mockLoadRows.mockResolvedValue({ members: [member()], gapCount: 2 });
    expect(collectText(await render(await TicketsContent({ actor, searchParams: {} })))).toContain(
      "2 confirmed attendees without tickets",
    );
  });

  it("keeps an org with no event on its annual rows for the rendered year", async () => {
    const scope = { kind: "annual", year: 2026 };
    mockGetScope.mockResolvedValue(scope);
    mockLoadRows.mockResolvedValue({ members: [member()], gapCount: 1 });
    const tree = await render(await TicketsContent({ actor, searchParams: {} }));
    expect(mockLoadRows).toHaveBeenCalledWith("org-1", scope, {});
    expect(boundScopes(tree)).toEqual(["annual:2026"]);
    expect(collectText(tree)).toContain("still need tickets");
    expect(collectText(tree)).not.toContain("Participation");
  });

  it("keys the editor by the scope token, so switching events remounts it", async () => {
    const { TicketStatusSelect } = await import("./ticket-status-select");
    mockLoadRows.mockResolvedValue({ members: [member()], gapCount: 0 });
    mockGetScope.mockResolvedValue({ kind: "event", event: eventA, year: 2030 });
    const first = editorKeys(await TicketsContent({ actor, searchParams: {} }), TicketStatusSelect);
    mockGetScope.mockResolvedValue({ kind: "event", event: { ...eventA, id: "event-b" }, year: 2030 });
    const second = editorKeys(await TicketsContent({ actor, searchParams: {} }), TicketStatusSelect);
    // A new key makes React drop the old editor's state instead of carrying it to event B.
    expect(first).toEqual(["event-a"]);
    expect(second).toEqual(["event-b"]);
  });
});
