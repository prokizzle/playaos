import type { ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockGetScope, mockLoadRows, mockHasAdminRole } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockHasAdminRole: vi.fn(),
  mockGetScope: vi.fn(),
  mockLoadRows: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: (path: string) => {
    throw new Error(`NEXT_REDIRECT ${path}`);
  },
}));
vi.mock("@playa-os/portal-auth/roles", () => ({ hasAdminRole: mockHasAdminRole }));
vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: mockRequireAdminContext }));
vi.mock("@/lib/request-event-scope", () => ({
  getRequestEventScope: mockGetScope,
  eventScopeToken: (scope: { kind: string; year: number; event?: { id: string } }) =>
    scope.kind === "event" ? scope.event?.id : `annual:${scope.year}`,
}));
vi.mock("./vehicle-pass-rows", () => ({ loadVehiclePassRows: mockLoadRows }));
vi.mock("./actions", () => ({ updateVehiclePassStatus: vi.fn() }));
vi.mock("@/components/event-required-notice", () => ({
  EventRequiredNotice: (props: { year: number }) => ({ props: { children: `EventRequiredNotice ${props.year}` } }),
}));
vi.mock("@playaos/ui-kit", () => ({ Card: ({ children }: { children?: ReactNode }) => children ?? null }));
vi.mock("./vehicle-pass-status-select", () => ({
  VehiclePassStatusSelect: (props: Record<string, unknown>) => ({ props: { ...props, children: null } }),
}));

const { default: AdminVehiclePassesPage, VehiclePassesContent } = await import("./page");

function collectText(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(" ");
  if (typeof node === "object") return collectText((node as { props?: { children?: unknown } }).props?.children);
  return "";
}

async function render(node: unknown): Promise<unknown> {
  if (node == null || typeof node !== "object") return node;
  if (Array.isArray(node)) return Promise.all(node.map(render));
  const el = node as { type?: unknown; props?: Record<string, unknown> };
  if (typeof el.type === "function") return render(await (el.type as (p: unknown) => unknown)(el.props ?? {}));
  if (!el.props) return node;
  return { ...el, props: { ...el.props, children: await render(el.props.children) } };
}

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
const member = { id: "member-1", name: "Ada", email: "ada@example.com", vehicle_pass_status: "need_pass" };

describe("admin vehicle passes page scope (ADR-132)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("renders EventRequiredNotice for an ambiguous year without loading rows", async () => {
    mockGetScope.mockResolvedValue({ kind: "event_required", year: 2030, candidates: [] });
    const tree = await render(await VehiclePassesContent({ actor }));
    expect(collectText(tree)).toContain("EventRequiredNotice 2030");
    expect(mockGetScope).toHaveBeenCalledWith(actor, "manage");
    expect(mockLoadRows).not.toHaveBeenCalled();
  });

  it("shows the event's capacity, participation columns and binds the event token", async () => {
    const scope = { kind: "event", event: eventA, year: 2030 };
    mockGetScope.mockResolvedValue(scope);
    mockLoadRows.mockResolvedValue({
      members: [{ ...member, participation: { status: "confirmed", attendance: "attending" } }],
      gapCount: 1,
      capacity: { totalAllocated: 10, assignedCount: 4, remaining: 6 },
    });
    const tree = await render(await VehiclePassesContent({ actor }));
    expect(mockLoadRows).toHaveBeenCalledWith("org-1", scope);
    expect(boundScopes(tree)).toEqual(["event-a"]);
    const text = collectText(tree);
    expect(text).toContain("allocated passes assigned");
    expect(text).toContain("confirmed");
  });

  it("keeps an org with no event on the annual rows of the rendered year", async () => {
    const scope = { kind: "annual", year: 2026 };
    mockGetScope.mockResolvedValue(scope);
    mockLoadRows.mockResolvedValue({ members: [member], gapCount: 1 });
    const tree = await render(await VehiclePassesContent({ actor }));
    expect(boundScopes(tree)).toEqual(["annual:2026"]);
    expect(collectText(tree)).not.toContain("allocated passes");
  });

  it("keys the editor by the scope token, so switching events remounts it", async () => {
    const { VehiclePassStatusSelect } = await import("./vehicle-pass-status-select");
    mockLoadRows.mockResolvedValue({ members: [member], gapCount: 0 });
    mockGetScope.mockResolvedValue({ kind: "event", event: eventA, year: 2030 });
    const first = editorKeys(await VehiclePassesContent({ actor }), VehiclePassStatusSelect);
    mockGetScope.mockResolvedValue({ kind: "event", event: { ...eventA, id: "event-b" }, year: 2030 });
    const second = editorKeys(await VehiclePassesContent({ actor }), VehiclePassStatusSelect);
    // A new key makes React drop the old editor's state instead of carrying it to event B.
    expect(first).toEqual(["event-a"]);
    expect(second).toEqual(["event-b"]);
  });

  it("scopes a verified operations delegate as an organizer for the content", async () => {
    mockRequireAdminContext.mockResolvedValue({ ...actor, profileId: "delegate-1", role: "member" });
    mockHasAdminRole.mockResolvedValue(true);
    const tree = (await AdminVehiclePassesPage()) as { props: { children: { props: { actor: unknown } } } };
    expect(mockHasAdminRole).toHaveBeenCalledWith("operations");
    expect(tree.props.children.props.actor).toEqual({ ...actor, profileId: "delegate-1", role: "admin" });
  });

  it("redirects a caller without the operations role", async () => {
    mockRequireAdminContext.mockResolvedValue({ ...actor, profileId: "delegate-1", role: "member" });
    mockHasAdminRole.mockResolvedValue(false);
    await expect(AdminVehiclePassesPage()).rejects.toThrow("NEXT_REDIRECT /admin");
  });
});
