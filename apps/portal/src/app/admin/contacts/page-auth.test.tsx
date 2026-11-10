import type { ReactElement, ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockHasAllScopes, mockGetRequestEventScope, mockScopeUnavailable } = vi.hoisted(
  () => ({
    mockRequireAdminContext: vi.fn(),
    mockHasAllScopes: vi.fn(),
    mockGetRequestEventScope: vi.fn(),
    mockScopeUnavailable: vi.fn(() => null),
  }),
);

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mockRequireAdminContext,
}));

vi.mock("@/lib/delegated-event-scope", () => ({ delegatedScopeActor: (actor: unknown) => actor }));
// The real eventScopeToken binds the actions; only the scope lookup is mocked.
vi.mock("@/lib/request-event-scope", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/request-event-scope")>()),
  getRequestEventScope: mockGetRequestEventScope,
}));
vi.mock("@/components/admin-scope-unavailable", () => ({ AdminScopeUnavailable: mockScopeUnavailable }));

vi.mock("@playa-os/portal-data/google/scopes", () => ({
  hasAllScopes: mockHasAllScopes,
}));

// Tag the panel so we can assert which branch the page rendered.
const PANEL_TAG = Symbol("contacts-sync-panel");

vi.mock("./contacts-sync-panel", () => ({
  ContactsSyncPanel: Object.assign(() => null, { __tag: PANEL_TAG }),
}));

vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children }: { children?: ReactNode }) => children ?? null,
  Card: ({ children }: { children?: ReactNode }) => children ?? null,
  PageHeader: () => null,
  StatCard: () => null,
}));

const { default: AdminContactsPage, ContactsContent } = await import("./page");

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

/** Walk the JSX tree collecting text from string/number children. */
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

describe("admin contacts page gates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ userId: "user-1", orgId: "org-1", profileId: "p-1", role: "admin" });
    mockHasAllScopes.mockResolvedValue(true);
    mockGetRequestEventScope.mockResolvedValue({ kind: "annual", year: 2030 });
  });

  it("gates entry with requireAdminContext (§V.V2)", async () => {
    await AdminContactsPage();
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
  });

  // The connected/not-connected branch + scope check moved into <ContactsContent>
  // (rendered inside the page's Suspense boundary), so those assertions target it.
  it("renders ContactsSyncPanel when Google Contacts scopes are connected", async () => {
    mockHasAllScopes.mockResolvedValueOnce(true);
    const tree = await ContactsContent({ userId: "user-1", scopeToken: "annual:2030", keepsContacts: false });
    expect(findByTag(tree, PANEL_TAG)).not.toBeNull();
  });

  it("renders the not-connected branch when scopes are missing", async () => {
    mockHasAllScopes.mockResolvedValueOnce(false);
    const tree = await ContactsContent({ userId: "user-1", scopeToken: "annual:2030", keepsContacts: false });
    expect(findByTag(tree, PANEL_TAG)).toBeNull();
    expect(collectText(tree)).toContain("Google Contacts is not connected.");
  });

  it("calls requireAdminContext BEFORE hasAllScopes (ordering)", async () => {
    await AdminContactsPage();
    await ContactsContent({ userId: "user-1", scopeToken: "annual:2030", keepsContacts: false });
    const ctxOrder = mockRequireAdminContext.mock.invocationCallOrder[0];
    const scopesOrder = mockHasAllScopes.mock.invocationCallOrder[0];
    expect(ctxOrder).toBeLessThan(scopesOrder);
  });

  it("asks for an event when two events share the year, before any Google check (ADR-132)", async () => {
    const scope = { kind: "event_required", year: 2030, candidates: [{ id: "a" }, { id: "b" }] };
    mockGetRequestEventScope.mockResolvedValue(scope);

    const tree = await AdminContactsPage();

    expect(findByTag(tree, PANEL_TAG)).toBeNull();
    const notice = JSON.stringify(tree, (_k, v) => (typeof v === "function" ? undefined : v));
    expect(notice).toContain('"action":"/admin/contacts"');
    expect(mockHasAllScopes).not.toHaveBeenCalled();
  });

  it("binds event A's token into the content and the panel", async () => {
    mockGetRequestEventScope.mockResolvedValue({ kind: "event", event: { id: "event-a" }, year: 2030 });

    const tree = await AdminContactsPage();
    const content = JSON.stringify(tree, (_k, v) => (typeof v === "function" ? undefined : v));
    expect(content).toContain('"scopeToken":"event-a"');

    const panelTree = await ContactsContent({ userId: "user-1", scopeToken: "event-a", keepsContacts: true });
    expect(findByTag(panelTree, PANEL_TAG)?.props).toMatchObject({ scopeToken: "event-a", keepsContacts: true });
  });
});
