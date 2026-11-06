import type { ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRequireOrgContext,
  mockHasAdminRole,
  mockGetScope,
  mockSelectWhere,
  mockRows,
  mockDefinitionScope,
  mockNotFound,
  mockRedirect,
} = vi.hoisted(() => ({
  mockRequireOrgContext: vi.fn(),
  mockHasAdminRole: vi.fn(),
  mockGetScope: vi.fn(),
  mockSelectWhere: vi.fn(),
  mockRows: vi.fn(),
  mockDefinitionScope: vi.fn(),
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

vi.mock("@/lib/request-event-scope", () => ({
  getRequestEventScope: mockGetScope,
  eventScopeToken: (scope: { kind: string; year: number; event?: { id: string } }) =>
    scope.kind === "event" ? scope.event?.id : `annual:${scope.year}`,
}));

// The scope predicate is unit-tested in portal-data; here we check which scope the page asks for.
vi.mock("@playa-os/portal-data/dues/definition-scope", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@playa-os/portal-data/dues/definition-scope")>();
  return { ...actual, definitionScope: mockDefinitionScope };
});

vi.mock("drizzle-orm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm")>();
  const col = (c: unknown) => (c as { name?: string }).name;
  return {
    ...actual,
    and: (...parts: unknown[]) => ({ and: parts }),
    eq: (c: unknown, v: unknown) => ({ eq: [col(c), v] }),
    asc: (c: unknown) => ({ asc: col(c) }),
  };
});

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => ({
      from: () => ({
        where: (...args: unknown[]) => {
          mockSelectWhere(...args);
          return { orderBy: () => Promise.resolve(mockRows()) };
        },
      }),
    }),
  },
}));

// Bound into forms only; page tests never call them.
vi.mock("./actions", () => ({
  createAddOn: vi.fn(),
  updateAddOn: vi.fn(),
  setAddOnActive: vi.fn(),
  deleteAddOn: vi.fn(),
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

const { default: AdminAddOnsPage } = await import("./page");

/** Walk JSX tree collecting all text content from string/number leaves. */
function collectText(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(" ");
  if (typeof node === "object") return collectText((node as { props?: { children?: unknown } }).props?.children);
  return "";
}

/** Render a tree, expanding function components (server components are plain functions here). */
async function render(node: unknown): Promise<unknown> {
  if (node == null || typeof node !== "object") return node;
  if (Array.isArray(node)) return Promise.all(node.map(render));
  const el = node as { type?: unknown; props?: Record<string, unknown> };
  if (typeof el.type === "function") return render(await (el.type as (p: unknown) => unknown)(el.props ?? {}));
  if (!el.props) return node;
  return { ...el, props: { ...el.props, children: await render(el.props.children) } };
}

/** Values of every hidden `scope` input in the rendered tree (one per editable form). */
function scopeInputs(node: unknown): unknown[] {
  if (node == null || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap(scopeInputs);
  const el = node as { type?: unknown; props?: Record<string, unknown> };
  const own = el.type === "input" && el.props?.name === "scope" ? [el.props.value] : [];
  return [...own, ...scopeInputs(el.props?.children)];
}

/** Every `<form>` element in the rendered tree. */
function forms(node: unknown): Array<{ key?: unknown; props: Record<string, unknown> }> {
  if (node == null || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap(forms);
  const el = node as { type?: unknown; key?: unknown; props?: Record<string, unknown> };
  const own = el.type === "form" && el.props ? [{ key: el.key, props: el.props }] : [];
  return [...own, ...forms(el.props?.children)];
}

const ctx = { orgId: "org-1", profileId: "admin-1", role: "admin", email: "admin@example.com" };
const actor = { orgId: "org-1", profileId: "admin-1", role: "admin" };
const eventA = { id: "event-a", name: "Event A 2030", slug: "event-a", startDate: "2030-08-25", endDate: null };

function addOn(overrides: Record<string, unknown> = {}) {
  return {
    id: "add-on-1",
    orgId: "org-1",
    eventId: "event-a",
    name: "rv",
    displayName: "RV Hookup",
    description: null,
    amount: "350.00",
    purchaseMethod: "givebutter",
    externalRef: "gb-1",
    countsForTierEligibility: false,
    year: 2030,
    isActive: true,
    ...overrides,
  };
}

async function renderPage() {
  return render(await AdminAddOnsPage());
}

describe("admin add-ons page scope (ADR-129/132)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockHasAdminRole.mockResolvedValue(true);
    mockRequireOrgContext.mockResolvedValue(ctx);
    mockGetScope.mockResolvedValue({ kind: "annual", year: 2030 });
    mockDefinitionScope.mockReturnValue("DEFINITION_SCOPE");
    mockRows.mockReturnValue([]);
  });

  it("redirects non-finance admins before resolving any scope", async () => {
    mockHasAdminRole.mockResolvedValue(false);
    await expect(AdminAddOnsPage()).rejects.toThrow("NEXT_REDIRECT");
    expect(mockGetScope).not.toHaveBeenCalled();
  });

  it("lists event A's own and reusable add-ons, not event B's, and binds A's token", async () => {
    mockGetScope.mockResolvedValue({ kind: "event", event: eventA, year: 2030 });
    mockRows.mockReturnValue([
      addOn(),
      addOn({ id: "reusable-1", eventId: null, year: null, name: "meal", displayName: "Meal Plan" }),
    ]);

    const tree = await renderPage();

    expect(mockGetScope).toHaveBeenCalledWith(actor, "manage");
    expect(mockDefinitionScope).toHaveBeenCalledWith(expect.anything(), { eventId: "event-a", year: 2030 });
    expect(mockSelectWhere).toHaveBeenCalledWith({ and: [{ eq: ["org_id", "org-1"] }, "DEFINITION_SCOPE"] });
    const text = collectText(tree);
    expect(text).toContain("RV Hookup");
    expect(text).toContain("Meal Plan");
    expect(text).toContain("Reusable across events");
    // One edit form for A's own row plus the create form; the reusable row is read-only.
    expect(scopeInputs(tree)).toEqual(["event-a", "event-a"]);
  });

  it("collapses a reusable add-on shadowed by the event's own definition of the same name", async () => {
    mockGetScope.mockResolvedValue({ kind: "event", event: eventA, year: 2030 });
    mockRows.mockReturnValue([
      addOn({ id: "reusable-rv", eventId: null, year: null, displayName: "Reusable RV" }),
      addOn({ displayName: "Event RV" }),
    ]);

    const text = collectText(await renderPage());

    expect(text).toContain("Event RV");
    expect(text).not.toContain("Reusable RV");
  });

  it("lists the configured year's annual add-ons and binds the annual token", async () => {
    mockRows.mockReturnValue([addOn({ eventId: null })]);

    const tree = await renderPage();

    expect(mockDefinitionScope).toHaveBeenCalledWith(expect.anything(), { eventId: null, year: 2030 });
    expect(scopeInputs(tree)).toEqual(["annual:2030", "annual:2030"]);
  });

  it("uses the resolved scope's year in January, not the server clock", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      vi.setSystemTime(new Date("2031-01-15T12:00:00Z"));
      const tree = await renderPage();
      expect(mockDefinitionScope).toHaveBeenCalledWith(expect.anything(), { eventId: null, year: 2030 });
      expect(scopeInputs(tree)).toEqual(["annual:2030"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("renders EventRequiredNotice for an ambiguous year without loading any rows", async () => {
    mockGetScope.mockResolvedValue({
      kind: "event_required",
      year: 2030,
      candidates: [eventA, { ...eventA, id: "b" }],
    });

    const text = collectText(await renderPage());

    expect(text).toContain("EventRequiredNotice 2030 2 /admin/settings/add-ons");
    expect(mockSelectWhere).not.toHaveBeenCalled();
  });

  it("renders the set-up-a-year message when no camp year is configured", async () => {
    mockGetScope.mockResolvedValue({ kind: "year_required", reason: "no_active_year" });

    const text = collectText(await renderPage());

    expect(text).toContain("No active camp year");
    expect(mockSelectWhere).not.toHaveBeenCalled();
  });

  it("asks for event dates when the selected event is undated", async () => {
    mockGetScope.mockResolvedValue({ kind: "year_required", reason: "undated_event" });
    expect(collectText(await renderPage())).toContain("set its dates");
  });

  it("404s an explicit event the admin cannot use", async () => {
    mockGetScope.mockResolvedValue({ kind: "event_not_found" });
    await expect(renderPage()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mockSelectWhere).not.toHaveBeenCalled();
  });
  it("scopes a finance delegate (role member) as an organizer and renders the page", async () => {
    mockRequireOrgContext.mockResolvedValue({ ...ctx, profileId: "delegate-1", role: "member" });
    mockRows.mockReturnValue([addOn({ eventId: null })]);

    const text = collectText(await renderPage());

    expect(mockGetScope).toHaveBeenCalledWith({ orgId: "org-1", profileId: "delegate-1", role: "admin" }, "manage");
    expect(text).toContain("RV Hookup");
  });

  it("redirects a plain member without the finance role before resolving any scope", async () => {
    mockRequireOrgContext.mockResolvedValue({ ...ctx, profileId: "member-1", role: "member" });
    mockHasAdminRole.mockResolvedValue(false);

    await expect(AdminAddOnsPage()).rejects.toThrow("NEXT_REDIRECT");
    expect(mockRedirect).toHaveBeenCalledWith("/admin");
    expect(mockGetScope).not.toHaveBeenCalled();
    expect(mockSelectWhere).not.toHaveBeenCalled();
  });

  it("keys the Add add-on form by the scope token so a draft remounts empty under another event", async () => {
    mockGetScope.mockResolvedValue({ kind: "event", event: eventA, year: 2030 });
    const underA = forms(await renderPage()).find((f) => scopeInputs(f.props.children).length > 0 && f.key);

    mockGetScope.mockResolvedValue({ kind: "event", event: { ...eventA, id: "event-b" }, year: 2030 });
    const underB = forms(await renderPage()).find((f) => scopeInputs(f.props.children).length > 0 && f.key);

    expect(underA?.key).toBe("event-a");
    expect(collectText(underA?.props.children)).toContain("Add add-on");
    expect(underB?.key).toBe("event-b");
  });
});
