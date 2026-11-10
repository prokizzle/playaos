import type { ReactElement, ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockHasAllScopes, mockGetPreview, mockGetRequestEventScope, mockScopeUnavailable } =
  vi.hoisted(() => ({
    mockRequireAdminContext: vi.fn(),
    mockHasAllScopes: vi.fn(),
    mockGetPreview: vi.fn(),
    mockGetRequestEventScope: vi.fn(),
    mockScopeUnavailable: vi.fn(() => null),
  }));

vi.mock("@/lib/delegated-event-scope", () => ({ delegatedScopeActor: (actor: unknown) => actor }));
// The real eventScopeToken binds the actions; only the scope lookup is mocked.
vi.mock("@/lib/request-event-scope", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/request-event-scope")>()),
  getRequestEventScope: mockGetRequestEventScope,
}));
vi.mock("@/components/admin-scope-unavailable", () => ({ AdminScopeUnavailable: mockScopeUnavailable }));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mockRequireAdminContext,
}));

vi.mock("@playa-os/portal-data/google/scopes", () => ({
  hasAllScopes: mockHasAllScopes,
}));

vi.mock("./actions", () => ({
  getContactsSyncPreview: mockGetPreview,
  syncMembersToGoogleContacts: vi.fn(),
}));

const STATUS_TAG = Symbol("sync-status");

vi.mock("./sync-status", () => ({
  SyncStatus: Object.assign(() => null, { __tag: STATUS_TAG }),
}));

vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children }: { children?: ReactNode }) => children ?? null,
  Card: ({ children }: { children?: ReactNode }) => children ?? null,
  PageHeader: () => null,
  StatCard: () => null,
}));

const { default: AdminContactsSyncPage } = await import("./page");

function findByTag(node: unknown, tag: symbol): ReactElement | null {
  if (!node || typeof node !== "object") return null;
  const el = node as ReactElement & { type?: { __tag?: symbol } };
  if (el.type && (el.type as { __tag?: symbol }).__tag === tag) return el;
  const children = (el.props as { children?: unknown })?.children;
  if (Array.isArray(children)) {
    for (const child of children) {
      const hit = findByTag(child, tag);
      if (hit) return hit;
    }
  } else if (children) {
    return findByTag(children, tag);
  }
  return null;
}

function collectText(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(" ");
  if (typeof node === "object") {
    const el = node as ReactElement;
    const children = (el.props as { children?: unknown })?.children;
    return collectText(children);
  }
  return "";
}

describe("admin contacts-sync page gates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ userId: "user-1", orgId: "org-1", profileId: "user-1", role: "admin" });
    mockGetRequestEventScope.mockResolvedValue({ kind: "annual", year: 2030 });
    mockHasAllScopes.mockResolvedValue(true);
    mockGetPreview.mockResolvedValue({ success: true, data: { preview: [], totalCount: 0 } });
  });

  it("gates entry with requireAdminContext (§V.V2)", async () => {
    await AdminContactsSyncPage();
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
  });

  it("calls requireAdminContext BEFORE hasAllScopes (ordering)", async () => {
    await AdminContactsSyncPage();
    const ctxOrder = mockRequireAdminContext.mock.invocationCallOrder[0];
    const scopesOrder = mockHasAllScopes.mock.invocationCallOrder[0];
    expect(ctxOrder).toBeLessThan(scopesOrder);
  });

  it("renders SyncStatus when Google Contacts scopes are connected", async () => {
    mockHasAllScopes.mockResolvedValueOnce(true);
    const tree = await AdminContactsSyncPage();
    expect(findByTag(tree, STATUS_TAG)).not.toBeNull();
  });

  it("renders not-connected branch when scopes are missing (and skips preview fetch)", async () => {
    mockHasAllScopes.mockResolvedValueOnce(false);
    const tree = await AdminContactsSyncPage();
    expect(findByTag(tree, STATUS_TAG)).toBeNull();
    expect(collectText(tree)).toContain("Google Contacts is not connected.");
    expect(mockGetPreview).not.toHaveBeenCalled();
  });

  it("falls back to an empty preview when getContactsSyncPreview fails", async () => {
    mockGetPreview.mockResolvedValueOnce({ success: false, error: "boom", code: "UNKNOWN" });
    const tree = await AdminContactsSyncPage();
    const status = findByTag(tree, STATUS_TAG);
    expect(status).not.toBeNull();
    expect((status?.props as { preview?: unknown[]; totalCount?: number })?.preview).toEqual([]);
    expect((status?.props as { preview?: unknown[]; totalCount?: number })?.totalCount).toBe(0);
  });

  it("asks for an event when two events share the year, and previews nothing (ADR-132)", async () => {
    const scope = { kind: "event_required", year: 2030, candidates: [{ id: "a" }, { id: "b" }] };
    mockGetRequestEventScope.mockResolvedValue(scope);

    const tree = await AdminContactsSyncPage();

    expect(findByTag(tree, STATUS_TAG)).toBeNull();
    expect(mockGetPreview).not.toHaveBeenCalled();
    const rendered = JSON.stringify(tree, (_k, v) => (typeof v === "function" ? undefined : v));
    expect(rendered).toContain('"action":"/admin/contacts-sync"');
  });

  it("previews and syncs event A with A's token", async () => {
    mockGetRequestEventScope.mockResolvedValue({ kind: "event", event: { id: "event-a" }, year: 2030 });

    const tree = await AdminContactsSyncPage();

    expect(mockGetPreview).toHaveBeenCalledWith("event-a");
    expect(findByTag(tree, STATUS_TAG)?.props).toMatchObject({ scopeToken: "event-a" });
  });

  it("keeps the annual path for an org with no events", async () => {
    const tree = await AdminContactsSyncPage();

    expect(mockGetPreview).toHaveBeenCalledWith("annual:2030");
    expect(findByTag(tree, STATUS_TAG)?.props).toMatchObject({ scopeToken: "annual:2030" });
  });
});
