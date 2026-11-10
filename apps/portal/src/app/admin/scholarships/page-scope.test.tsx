import type { ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The admin scholarships page reads and creates in the request's event scope, never the active
 * year (ADR-132, playa-0i3qp.11.2.19).
 */
const h = vi.hoisted(() => ({
  getRequestEventScope: vi.fn(),
  requireFeature: vi.fn(),
  scopeUnavailable: vi.fn(() => null),
  loadData: vi.fn(),
  createFromForm: vi.fn(),
}));

vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@playa-os/portal-auth/roles", () => ({ hasAdminRole: vi.fn().mockResolvedValue(true) }));
vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: vi.fn().mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" }),
}));
vi.mock("@/lib/event-features", () => ({ requireEventFeatureInScope: h.requireFeature }));
// The real eventScopeToken binds the create action; only the scope lookup is mocked.
vi.mock("@/lib/request-event-scope", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/request-event-scope")>()),
  getRequestEventScope: h.getRequestEventScope,
}));
vi.mock("@/components/admin-scope-unavailable", () => ({ AdminScopeUnavailable: h.scopeUnavailable }));
vi.mock("./page-data", () => ({ loadAdminScholarshipsData: h.loadData }));
vi.mock("./actions", () => ({
  createScholarshipFromForm: h.createFromForm,
  deleteScholarshipFromForm: vi.fn(),
  markScholarshipExpired: vi.fn(),
  markScholarshipUsed: vi.fn(),
  reactivateScholarship: vi.fn(),
  refreshScholarshipsFromGivebutter: vi.fn(),
}));
vi.mock("./refresh-from-givebutter-button", () => ({ RefreshFromGivebutterButton: () => null }));
vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children }: { children?: ReactNode }) => children ?? null,
  Card: ({ children }: { children?: ReactNode }) => children ?? null,
}));

const { default: AdminScholarshipsPage } = await import("./page");

const EMPTY_DATA = {
  scholarshipRows: [],
  availableMembers: [],
  discountsApplied: [],
  stats: { totalAssigned: 0, totalUsed: 0, totalExpired: 0, totalAmount: 0, usedAmount: 0 },
  usersWithSucceededPayment: new Set<string>(),
  paymentLookupErrorMessage: null,
};

type Node = { type: unknown; props: { children?: unknown; [key: string]: unknown } };
/** The props of the first element matching `predicate` in a rendered server-component tree. */
function find(tree: unknown, predicate: (node: Node) => boolean): Node | undefined {
  if (!tree || typeof tree !== "object") return undefined;
  if (Array.isArray(tree)) {
    for (const child of tree) {
      const found = find(child, predicate);
      if (found) return found;
    }
    return undefined;
  }
  const node = tree as Node;
  if (predicate(node)) return node;
  return find(node.props?.children, predicate);
}

const render = () => AdminScholarshipsPage({ searchParams: Promise.resolve({}) });

/** Submits the rendered create form; fails the test when the page rendered no form. */
function submitForm(tree: unknown) {
  const form = find(tree, (n) => n.type === "form");
  if (!form) throw new Error("expected the page to render the create form");
  (form.props.action as (data: FormData) => unknown)(new FormData());
}

describe("AdminScholarshipsPage event scope (playa-0i3qp.11.2.19)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.requireFeature.mockReset().mockResolvedValue(undefined);
    h.loadData.mockResolvedValue(EMPTY_DATA);
  });

  it.each(["burn", "regional"])("lists and creates in same-year event %s", async (eventId) => {
    h.getRequestEventScope.mockResolvedValue({ kind: "event", event: { id: eventId }, year: 2030 });

    const tree = await render();

    expect(h.loadData).toHaveBeenCalledWith("org-1", { year: 2030, eventId });
    submitForm(tree);
    expect(h.createFromForm).toHaveBeenCalledWith(eventId, expect.any(FormData));
  });

  it("uses the annual scope's year on the annual path", async () => {
    h.getRequestEventScope.mockResolvedValue({ kind: "annual", year: 2030 });

    const tree = await render();

    expect(h.loadData).toHaveBeenCalledWith("org-1", { year: 2030 });
    expect(h.requireFeature).toHaveBeenCalledWith("DuesPayments", "org-1", null);
    submitForm(tree);
    expect(h.createFromForm).toHaveBeenCalledWith("annual:2030", expect.any(FormData));
  });

  it("asks for an event when two events share the year, and reads nothing", async () => {
    const scope = { kind: "event_required", year: 2030, candidates: [{ id: "burn" }, { id: "regional" }] };
    h.getRequestEventScope.mockResolvedValue(scope);

    const tree = await render();

    expect(find(tree, (n) => n.type === h.scopeUnavailable)?.props).toMatchObject({
      scope,
      action: "/admin/scholarships",
    });
    expect(h.loadData).not.toHaveBeenCalled();
  });

  it("404s an implicitly resolved event with dues off, before reading scholarships", async () => {
    h.getRequestEventScope.mockResolvedValue({ kind: "event", event: { id: "solo" }, year: 2030 });
    const notFound = new Error("NEXT_NOT_FOUND");
    h.requireFeature.mockRejectedValue(notFound);

    await expect(render()).rejects.toBe(notFound);

    expect(h.requireFeature).toHaveBeenCalledWith("DuesPayments", "org-1", "solo");
    expect(h.loadData).not.toHaveBeenCalled();
  });
});
