import type { ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockHasAdminRole: vi.fn(),
  mockGetScope: vi.fn(),
  mockRequireFeature: vi.fn(),
  mockGetMembers: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT ${to}`);
  },
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: h.mockRequireAdminContext }));
vi.mock("@playa-os/portal-auth/roles", () => ({ hasAdminRole: h.mockHasAdminRole }));
vi.mock("@/lib/event-features", () => ({ requireEventFeatureInScope: h.mockRequireFeature }));
vi.mock("@/lib/request-event-scope", () => ({
  getRequestEventScope: h.mockGetScope,
  eventScopeToken: (scope: { kind: string; year: number; event?: { id: string } }) =>
    scope.kind === "event" ? scope.event?.id : `annual:${scope.year}`,
}));
vi.mock("@/components/admin-scope-unavailable", () => ({
  AdminScopeUnavailable: function AdminScopeUnavailable() {
    return null;
  },
}));
vi.mock("./actions", () => ({ getUnsureDateMembers: h.mockGetMembers }));
vi.mock("./unsure-dates-list", () => ({
  UnsureDatesList: function UnsureDatesList() {
    return null;
  },
}));
vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children }: { children?: ReactNode }) => children ?? null,
  Card: ({ children }: { children?: ReactNode }) => children ?? null,
}));

const { default: UnsureDatesPage } = await import("./page");

const ADMIN = { orgId: "org-1", profileId: "admin-1", role: "admin" };
const EVENT_SCOPE = { kind: "event", event: { id: "event-a", name: "Burn 2026" }, year: 2026 };
const MEMBER = { id: "p-1", email: null, first_name: null, name: "Ann", arrival_date: null, departure_date: null };

function find(node: unknown, typeName: string): { props?: Record<string, unknown> } | null {
  if (node == null || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = find(child, typeName);
      if (found) return found;
    }
    return null;
  }
  const el = node as { type?: { name?: string } | string; props?: { children?: unknown } };
  const name = typeof el.type === "function" ? el.type.name : el.type;
  if (name === typeName) return el;
  return find(el.props?.children, typeName);
}

function collectText(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(" ");
  if (typeof node === "object") return collectText((node as { props?: { children?: unknown } }).props?.children);
  return "";
}

beforeEach(() => {
  vi.clearAllMocks();
  h.mockRequireAdminContext.mockResolvedValue(ADMIN);
  h.mockHasAdminRole.mockResolvedValue(true);
  h.mockGetScope.mockResolvedValue(EVENT_SCOPE);
  h.mockRequireFeature.mockResolvedValue(undefined);
  h.mockGetMembers.mockResolvedValue({ success: true, data: [MEMBER] });
});

describe("unsure travel dates page", () => {
  it("redirects a caller without the operations role before resolving any scope", async () => {
    h.mockHasAdminRole.mockResolvedValueOnce(false);

    await expect(UnsureDatesPage()).rejects.toThrow("NEXT_REDIRECT /admin");
    expect(h.mockHasAdminRole).toHaveBeenCalledWith("operations");
    expect(h.mockGetScope).not.toHaveBeenCalled();
    expect(h.mockGetMembers).not.toHaveBeenCalled();
  });

  it("scopes an operations delegate as an admin of their own org", async () => {
    h.mockRequireAdminContext.mockResolvedValueOnce({ orgId: "org-1", profileId: "delegate-1", role: "member" });

    await UnsureDatesPage();

    expect(h.mockGetScope).toHaveBeenCalledWith({ orgId: "org-1", profileId: "delegate-1", role: "admin" }, "manage");
  });

  it("lists the selected event's members via the bound scope token and links back to that event", async () => {
    const tree = await UnsureDatesPage();

    expect(h.mockRequireFeature).toHaveBeenCalledWith("ShelterManagement", "org-1", "event-a");
    expect(h.mockGetMembers).toHaveBeenCalledWith("event-a");
    expect(find(tree, "UnsureDatesList")?.props).toEqual({ members: [MEMBER] });
    expect(find(tree, "UnsureDatesHeader")?.props).toEqual({ backHref: "/admin/logistics?eventId=event-a" });
  });

  it("names the scope in the all-confirmed state", async () => {
    h.mockGetMembers.mockResolvedValueOnce({ success: true, data: [] });

    expect(collectText(await UnsureDatesPage()).replace(/\s+/g, " ")).toContain(
      "Everyone attending Burn 2026 has confirmed",
    );
  });

  it("binds the annual token on the annual path", async () => {
    h.mockGetScope.mockResolvedValueOnce({ kind: "annual", year: 2026 });

    const tree = await UnsureDatesPage();

    expect(h.mockGetMembers).toHaveBeenCalledWith("annual:2026");
    expect(find(tree, "UnsureDatesHeader")?.props).toEqual({ backHref: "/admin/logistics" });
  });

  it("renders the event-required notice without reading members", async () => {
    const scope = { kind: "event_required", year: 2026, candidates: [] };
    h.mockGetScope.mockResolvedValueOnce(scope);

    const tree = await UnsureDatesPage();

    expect(find(tree, "AdminScopeUnavailable")?.props).toEqual(
      expect.objectContaining({ scope, action: "/admin/logistics/unsure-dates" }),
    );
    expect(h.mockGetMembers).not.toHaveBeenCalled();
  });
});
