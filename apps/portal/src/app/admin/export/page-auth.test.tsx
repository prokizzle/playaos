import type { ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The Ops Binder page gates on admin, then renders the request's event scope (ADR-132,
 * playa-0i3qp.11.2.16): an ambiguous year asks for an event and reads nothing, and a rendered
 * scope binds its token into every export button. Counts come from the scope, never the clock.
 */
const h = vi.hoisted(() => ({
  requireAdminContext: vi.fn(),
  getRequestEventScope: vi.fn(),
  listScopeAttendees: vi.fn(),
  scopeUnavailable: vi.fn(() => null),
  exportButtons: vi.fn(() => null),
  syncSheetsButton: vi.fn(() => null),
  select: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: h.requireAdminContext }));
vi.mock("@/lib/delegated-event-scope", () => ({ delegatedScopeActor: (actor: unknown) => actor }));
// The real eventScopeToken binds the buttons; only the scope lookup is mocked.
vi.mock("@/lib/request-event-scope", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/request-event-scope")>()),
  getRequestEventScope: h.getRequestEventScope,
}));
vi.mock("@/lib/scope-attendees", () => ({ listScopeAttendees: h.listScopeAttendees }));
vi.mock("@/components/admin-scope-unavailable", () => ({ AdminScopeUnavailable: h.scopeUnavailable }));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { select: h.select } }));
vi.mock("@playaos/ui-kit", () => ({
  Card: ({ children }: { children?: ReactNode }) => children ?? null,
}));
vi.mock("./export-buttons", () => ({ ExportButtons: h.exportButtons, SyncAllSheetsButton: h.syncSheetsButton }));

const { default: ExportPage } = await import("./page");

type Node = { type: unknown; props: { children?: unknown; [key: string]: unknown } };

/** Props of every element of `type` in a rendered server-component tree. */
function allPropsOf(tree: unknown, type: unknown, out: Record<string, unknown>[] = []): Record<string, unknown>[] {
  if (!tree || typeof tree !== "object") return out;
  if (Array.isArray(tree)) {
    for (const child of tree) allPropsOf(child, type, out);
    return out;
  }
  const node = tree as Node;
  if (node.type === type) out.push(node.props);
  allPropsOf(node.props?.children, type, out);
  return out;
}

function collectText(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(" ");
  if (typeof node === "object") return collectText((node as Node).props?.children);
  return "";
}

describe("admin export page event scope", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.requireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" });
    h.listScopeAttendees.mockResolvedValue([{ profileId: "m1" }, { profileId: "m2" }]);
    h.select.mockImplementation(() => ({ from: () => ({ where: async () => [{ count: 3 }] }) }));
  });

  it("gates on admin before resolving the scope", async () => {
    h.getRequestEventScope.mockResolvedValue({ kind: "annual", year: 2030 });
    await ExportPage();
    expect(h.requireAdminContext.mock.invocationCallOrder[0]).toBeLessThan(
      h.getRequestEventScope.mock.invocationCallOrder[0] ?? 0,
    );
    expect(h.getRequestEventScope).toHaveBeenCalledWith(expect.objectContaining({ orgId: "org-1" }), "manage");
  });

  it("asks for an event when two events share the year, and reads nothing", async () => {
    const scope = { kind: "event_required", year: 2030, candidates: [{ id: "a" }, { id: "b" }] };
    h.getRequestEventScope.mockResolvedValue(scope);

    const tree = await ExportPage();

    expect(allPropsOf(tree, h.scopeUnavailable)[0]).toMatchObject({ scope, action: "/admin/export" });
    expect(allPropsOf(tree, h.exportButtons)).toHaveLength(0);
    expect(h.select).not.toHaveBeenCalled();
    expect(h.listScopeAttendees).not.toHaveBeenCalled();
  });

  it("binds event A's token into every export and counts A's attendees", async () => {
    const scope = { kind: "event", event: { id: "event-a", slug: "burn" }, year: 2030 };
    h.getRequestEventScope.mockResolvedValue(scope);

    const tree = await ExportPage();

    const buttons = allPropsOf(tree, h.exportButtons);
    expect(buttons).toHaveLength(5);
    expect(new Set(buttons.map((b) => b.scopeToken))).toEqual(new Set(["event-a"]));
    expect(allPropsOf(tree, h.syncSheetsButton)).toEqual([{ scopeToken: "event-a" }]);
    expect(h.listScopeAttendees).toHaveBeenCalledWith("org-1", scope);
    expect(collectText(tree)).toMatch(/Member roster \(\s*2\s*members\)/);
  });

  it("keeps the annual path for an org with no events", async () => {
    h.getRequestEventScope.mockResolvedValue({ kind: "annual", year: 2030 });

    const tree = await ExportPage();

    expect(new Set(allPropsOf(tree, h.exportButtons).map((b) => b.scopeToken))).toEqual(new Set(["annual:2030"]));
    expect(allPropsOf(tree, h.syncSheetsButton)).toEqual([{ scopeToken: "annual:2030" }]);
    expect(allPropsOf(tree, h.scopeUnavailable)).toHaveLength(0);
  });
});
