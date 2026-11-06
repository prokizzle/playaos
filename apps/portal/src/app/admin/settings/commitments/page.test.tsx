import type { ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRequireOrgContext,
  mockHasAdminRole,
  mockGetScope,
  mockDefinitionScope,
  mockEffective,
  mockSelectWhere,
  mockRows,
  mockNotFound,
  mockRedirect,
} = vi.hoisted(() => ({
  mockRequireOrgContext: vi.fn(),
  mockHasAdminRole: vi.fn(),
  mockGetScope: vi.fn(),
  mockDefinitionScope: vi.fn(() => "definition-scope"),
  mockEffective: vi.fn((rows: unknown[]) => rows),
  mockSelectWhere: vi.fn(),
  mockRows: { value: [] as unknown[] },
  mockNotFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  mockRedirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));

vi.mock("next/navigation", () => ({ notFound: mockNotFound, redirect: mockRedirect }));
vi.mock("@playa-os/portal-auth/context", () => ({ requireOrgContext: mockRequireOrgContext }));
vi.mock("@playa-os/portal-auth/roles", () => ({ hasAdminRole: mockHasAdminRole }));
vi.mock("@playa-os/portal-data/dues/definition-scope", () => ({
  definitionScope: mockDefinitionScope,
  effectiveDefinitionsByName: mockEffective,
}));
vi.mock("@/lib/request-event-scope", () => ({
  getRequestEventScope: mockGetScope,
  eventScopeToken: (scope: { kind: string; year: number; event?: { id: string } }) =>
    scope.kind === "event" ? scope.event?.id : `annual:${scope.year}`,
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => ({
      from: () => ({
        where: (...args: unknown[]) => {
          mockSelectWhere(...args);
          return { orderBy: () => Promise.resolve(mockRows.value) };
        },
      }),
    }),
  },
}));
// The page only binds the actions into forms; these tests never call them.
vi.mock("./actions", () => ({
  createCommitment: vi.fn(),
  updateCommitment: vi.fn(),
  setCommitmentActive: vi.fn(),
  deleteCommitment: vi.fn(),
}));
vi.mock("@/components/event-required-notice", () => ({
  EventRequiredNotice: (props: { year: number; candidates: unknown[]; action: string }) => ({
    props: { children: `EventRequiredNotice ${props.year} ${props.candidates.length} ${props.action}` },
  }),
}));
vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children }: { children?: ReactNode }) => children ?? null,
  Card: ({ children }: { children?: ReactNode }) => children ?? null,
}));

const { commitments } = await import("@playa-os/db/schema");
const { default: AdminCommitmentsPage } = await import("./page");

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

/** Values of every hidden `scope` input in the tree. */
function scopeInputs(node: unknown): unknown[] {
  if (node == null || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap(scopeInputs);
  const el = node as { type?: unknown; props?: Record<string, unknown> };
  const own = el.type === "input" && el.props?.name === "scope" ? [el.props.value] : [];
  return [...own, ...scopeInputs(el.props?.children)];
}

/** Every `<form>` element in the tree. */
function forms(node: unknown): Array<{ key: unknown; props: Record<string, unknown> }> {
  if (node == null || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap(forms);
  const el = node as { type?: unknown; key?: unknown; props?: Record<string, unknown> };
  const own = el.type === "form" && el.props ? [{ key: el.key, props: el.props }] : [];
  return [...own, ...forms(el.props?.children)];
}

/** Ids of every `<input>` in the tree. */
function inputIds(node: unknown): unknown[] {
  if (node == null || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap(inputIds);
  const el = node as { type?: unknown; props?: Record<string, unknown> };
  const own = el.type === "input" && el.props?.id ? [el.props.id] : [];
  return [...own, ...inputIds(el.props?.children)];
}

const actor = { orgId: "org-1", profileId: "admin-1", role: "admin" };
const eventA = { id: "event-a", name: "First 2030", slug: "first-2030", startDate: "2030-06-01", endDate: null };
const row = (overrides: Record<string, unknown> = {}) => ({
  id: "c-1",
  orgId: "org-1",
  eventId: "event-a",
  year: 2030,
  name: "shifts_pledged",
  displayName: "Shifts Pledged",
  description: null,
  dataType: "integer",
  minValue: null,
  maxValue: null,
  defaultValue: null,
  isActive: true,
  ...overrides,
});

async function renderPage() {
  return render(await AdminCommitmentsPage());
}

describe("admin commitments page scope (ADR-129/132)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockHasAdminRole.mockResolvedValue(true);
    mockRequireOrgContext.mockResolvedValue({ ...actor, email: "admin@example.com" });
    mockGetScope.mockResolvedValue({ kind: "annual", year: 2026 });
    mockRows.value = [];
  });

  it("lists event A's own plus reusable definitions, collapsed by name, and binds A's token", async () => {
    mockGetScope.mockResolvedValue({ kind: "event", event: eventA, year: 2030 });
    mockRows.value = [row(), row({ id: "c-2", eventId: null, year: null, name: "early_arrival" })];

    const tree = await renderPage();

    expect(mockGetScope).toHaveBeenCalledWith(actor, "manage");
    expect(mockDefinitionScope).toHaveBeenCalledWith(commitments, { eventId: "event-a", year: 2030 });
    expect(mockEffective).toHaveBeenCalledWith(mockRows.value);
    expect(mockSelectWhere).toHaveBeenCalledTimes(1);
    // Only A's row is editable; the reusable row renders read-only. Plus the create form.
    expect(scopeInputs(tree)).toEqual(["event-a", "event-a"]);
    const text = collectText(tree);
    expect(text).toContain("First 2030");
    expect(text).toContain("Shared across events");
  });

  it("lists the annual year's definitions without collapsing and binds the annual token", async () => {
    mockRows.value = [row({ eventId: null, year: 2026 })];

    const tree = await renderPage();

    expect(mockDefinitionScope).toHaveBeenCalledWith(commitments, { eventId: null, year: 2026 });
    expect(mockEffective).not.toHaveBeenCalled();
    expect(scopeInputs(tree)).toEqual(["annual:2026", "annual:2026"]);
    expect(collectText(tree)).toContain("2026");
  });

  it("renders EventRequiredNotice for an ambiguous year without loading definitions", async () => {
    mockGetScope.mockResolvedValue({
      kind: "event_required",
      year: 2030,
      candidates: [eventA, { ...eventA, id: "b" }],
    });

    const tree = await renderPage();

    expect(collectText(tree)).toContain("EventRequiredNotice 2030 2 /admin/settings/commitments");
    expect(mockSelectWhere).not.toHaveBeenCalled();
  });

  it("renders a set-up message when no camp year is configured", async () => {
    mockGetScope.mockResolvedValue({ kind: "year_required", reason: "no_active_year" });

    const tree = await renderPage();

    expect(collectText(tree)).toContain("No active camp year");
    expect(mockSelectWhere).not.toHaveBeenCalled();
  });

  it("404s an explicit event the admin cannot use", async () => {
    mockGetScope.mockResolvedValue({ kind: "event_not_found" });
    await expect(renderPage()).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("redirects admins without the finance role before resolving scope", async () => {
    mockHasAdminRole.mockResolvedValue(false);
    await expect(AdminCommitmentsPage()).rejects.toThrow("NEXT_REDIRECT");
    expect(mockGetScope).not.toHaveBeenCalled();
  });

  it("keys the Add commitment form by the scope token so an event-A draft remounts under event B", async () => {
    mockGetScope.mockResolvedValue({ kind: "event", event: eventA, year: 2030 });
    const createForm = (tree: unknown) =>
      forms(tree).find((form) => inputIds(form.props.children).includes("new_commitment_name"));

    const treeA = await renderPage();
    expect(createForm(treeA)?.key).toBe("event-a");

    mockGetScope.mockResolvedValue({
      kind: "event",
      event: { ...eventA, id: "event-b", name: "Second 2030" },
      year: 2030,
    });
    const treeB = await renderPage();
    expect(createForm(treeB)?.key).toBe("event-b");
  });

  it("scopes a finance delegate (member role + finance) as an organizer and renders", async () => {
    mockRequireOrgContext.mockResolvedValue({ orgId: "org-1", profileId: "delegate-1", role: "member" });
    mockGetScope.mockResolvedValue({ kind: "event", event: eventA, year: 2030 });
    mockRows.value = [row()];

    const tree = await renderPage();

    expect(mockHasAdminRole).toHaveBeenCalledWith("finance");
    expect(mockGetScope).toHaveBeenCalledWith({ orgId: "org-1", profileId: "delegate-1", role: "admin" }, "manage");
    expect(scopeInputs(tree)).toEqual(["event-a", "event-a"]);
    expect(collectText(tree)).toContain("Shifts Pledged");
  });

  it("redirects a plain member without the finance role before resolving scope", async () => {
    mockRequireOrgContext.mockResolvedValue({ orgId: "org-1", profileId: "member-1", role: "member" });
    mockHasAdminRole.mockResolvedValue(false);

    await expect(AdminCommitmentsPage()).rejects.toThrow("NEXT_REDIRECT");
    expect(mockRedirect).toHaveBeenCalledWith("/admin");
    expect(mockGetScope).not.toHaveBeenCalled();
    expect(mockSelectWhere).not.toHaveBeenCalled();
  });
});
