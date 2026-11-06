import type { ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireOrgContext, mockHasAdminRole, mockGetScope, mockWhere, mockNotFound, mockRedirect, mockYearScope } =
  vi.hoisted(() => ({
    mockYearScope: vi.fn(),
    mockRequireOrgContext: vi.fn(),
    mockHasAdminRole: vi.fn(),
    mockGetScope: vi.fn(),
    mockWhere: vi.fn(),
    mockNotFound: vi.fn(() => {
      throw new Error("NEXT_NOT_FOUND");
    }),
    mockRedirect: vi.fn(() => {
      throw new Error("NEXT_REDIRECT");
    }),
  }));

vi.mock("@playa-os/portal-data/org/event-scope", () => ({ resolveEventScope: mockYearScope }));

vi.mock("next/navigation", () => ({ notFound: mockNotFound, redirect: mockRedirect }));
vi.mock("@playa-os/portal-auth/context", () => ({ requireOrgContext: mockRequireOrgContext }));
vi.mock("@playa-os/portal-auth/roles", () => ({ hasAdminRole: mockHasAdminRole }));

vi.mock("@/lib/request-event-scope", () => ({
  getRequestEventScope: mockGetScope,
  eventScopeToken: (scope: { kind: string; year: number; event?: { id: string } }) =>
    scope.kind === "event" ? scope.event?.id : `annual:${scope.year}`,
}));

vi.mock("drizzle-orm", () => ({
  and: (...conds: unknown[]) => ({ and: conds }),
  eq: (column: unknown, value: unknown) => ({ eq: [column, value] }),
  desc: (column: unknown) => ({ desc: column }),
}));

vi.mock("@playa-os/db/schema", () => ({
  discountCodes: { orgId: "discount_codes.org_id", year: "discount_codes.year", createdAt: "created_at" },
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => ({
      from: () => ({
        where: (clause: unknown) => {
          mockWhere(clause);
          return { orderBy: () => Promise.resolve([]) };
        },
      }),
    }),
  },
}));

vi.mock("./actions", () => ({ createDiscountCode: vi.fn(), toggleDiscountCode: vi.fn() }));

vi.mock("@/components/event-required-notice", () => ({
  EventRequiredNotice: (props: { year: number; candidates: unknown[]; action: string }) => ({
    props: { children: `EventRequiredNotice ${props.year} ${props.candidates.length} ${props.action}` },
  }),
}));

vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children }: { children?: ReactNode }) => children ?? null,
  Card: ({ children }: { children?: ReactNode }) => children ?? null,
}));

const { default: AdminDiscountsPage } = await import("./page");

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

/** Values of hidden `scope` inputs in the rendered tree. */
function scopeInputs(node: unknown): unknown[] {
  if (node == null || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap(scopeInputs);
  const el = node as { type?: unknown; props?: Record<string, unknown> };
  const own = el.type === "input" && el.props?.name === "scope" ? [el.props.value] : [];
  return [...own, ...scopeInputs(el.props?.children)];
}

/** React keys of `<form>` elements that carry a hidden `scope` input. */
function scopedFormKeys(node: unknown): unknown[] {
  if (node == null || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap(scopedFormKeys);
  const el = node as { type?: unknown; key?: unknown; props?: Record<string, unknown> };
  const own = el.type === "form" && scopeInputs(el.props?.children).length > 0 ? [el.key] : [];
  return [...own, ...scopedFormKeys(el.props?.children)];
}

const actor = { orgId: "org-1", profileId: "admin-1", role: "admin" };
// Finance delegate: role "member" with adminRoles ["finance"].
const delegate = { orgId: "org-1", profileId: "delegate-1", role: "member" };
const eventA = { id: "event-a", name: "Burn 2030", slug: "burn-2030", startDate: "2030-08-25", endDate: null };

describe("admin discounts page scope (ADR-129/132)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockHasAdminRole.mockReset().mockResolvedValue(true);
    mockRequireOrgContext.mockReset().mockResolvedValue({ ...actor, email: "admin@example.com" });
    mockGetScope.mockResolvedValue({ kind: "annual", year: 2030 });
    mockYearScope.mockResolvedValue({ status: "event", event: eventA });
  });

  it("notes that codes are year-wide when another event shares the event's year", async () => {
    mockGetScope.mockResolvedValue({ kind: "event", event: eventA, year: 2030 });
    mockYearScope.mockResolvedValue({ status: "event_required", year: 2030, candidates: [eventA, { id: "event-b" }] });

    const tree = await render(await AdminDiscountsPage());

    expect(mockYearScope).toHaveBeenCalledWith({ orgId: "org-1", year: 2030 });
    // collectText joins JSX text fragments with spaces.
    expect(collectText(tree)).toMatch(/year-wide.*every event in\s+2030\s*, not only\s+Burn 2030/);
  });

  it("shows no year-wide note when the event is alone in its year or on the annual path", async () => {
    mockGetScope.mockResolvedValue({ kind: "event", event: eventA, year: 2030 });
    expect(collectText(await render(await AdminDiscountsPage()))).not.toContain("year-wide");

    mockGetScope.mockResolvedValue({ kind: "annual", year: 2030 });
    expect(collectText(await render(await AdminDiscountsPage()))).not.toContain("year-wide");
  });

  it("lists event A's year for org A only and binds A's token into the create form", async () => {
    mockGetScope.mockResolvedValue({ kind: "event", event: eventA, year: 2030 });

    const tree = await render(await AdminDiscountsPage());

    expect(mockGetScope).toHaveBeenCalledWith(actor, "manage");
    expect(mockWhere).toHaveBeenCalledWith({
      and: [{ eq: ["discount_codes.year", 2030] }, { eq: ["discount_codes.org_id", "org-1"] }],
    });
    expect(scopeInputs(tree)).toEqual(["event-a"]);
  });

  it("lists the configured active year on the annual path and binds the annual token", async () => {
    mockGetScope.mockResolvedValue({ kind: "annual", year: 2026 });

    const tree = await render(await AdminDiscountsPage());

    expect(mockWhere).toHaveBeenCalledWith({
      and: [{ eq: ["discount_codes.year", 2026] }, { eq: ["discount_codes.org_id", "org-1"] }],
    });
    expect(scopeInputs(tree)).toEqual(["annual:2026"]);
  });

  it("renders EventRequiredNotice for an ambiguous year without querying codes", async () => {
    mockGetScope.mockResolvedValue({
      kind: "event_required",
      year: 2030,
      candidates: [eventA, { ...eventA, id: "b" }],
    });

    const tree = await render(await AdminDiscountsPage());

    expect(collectText(tree)).toContain("EventRequiredNotice 2030 2 /admin/settings/discounts");
    expect(mockWhere).not.toHaveBeenCalled();
  });

  it("renders the no-active-year message when no year is configured", async () => {
    mockGetScope.mockResolvedValue({ kind: "year_required", reason: "no_active_year" });

    const tree = await render(await AdminDiscountsPage());

    expect(collectText(tree)).toContain("No active camp year");
    expect(mockWhere).not.toHaveBeenCalled();
  });

  it("404s an explicit event the admin cannot use", async () => {
    mockGetScope.mockResolvedValue({ kind: "event_not_found" });
    await expect(render(await AdminDiscountsPage())).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("redirects non-finance admins before resolving any scope", async () => {
    mockHasAdminRole.mockResolvedValue(false);
    await expect(AdminDiscountsPage()).rejects.toThrow("NEXT_REDIRECT");
    expect(mockGetScope).not.toHaveBeenCalled();
  });

  it("keys the Create New Code form by the scope token so a draft remounts empty under another event", async () => {
    mockGetScope.mockResolvedValue({ kind: "event", event: eventA, year: 2030 });
    expect(scopedFormKeys(await render(await AdminDiscountsPage()))).toEqual(["event-a"]);

    mockGetScope.mockResolvedValue({ kind: "event", event: { ...eventA, id: "event-b" }, year: 2030 });
    expect(scopedFormKeys(await render(await AdminDiscountsPage()))).toEqual(["event-b"]);
  });

  it("renders for a finance delegate, scoping them as an organizer of their own org", async () => {
    mockRequireOrgContext.mockResolvedValue({ ...delegate, email: "delegate@example.com" });
    mockGetScope.mockResolvedValue({ kind: "event", event: eventA, year: 2030 });

    const tree = await render(await AdminDiscountsPage());

    expect(mockGetScope).toHaveBeenCalledWith({ ...delegate, role: "admin" }, "manage");
    expect(collectText(tree)).toContain("Create New Code");
    expect(scopeInputs(tree)).toEqual(["event-a"]);
  });

  it("redirects a plain member before resolving any scope", async () => {
    mockRequireOrgContext.mockResolvedValue({ ...delegate, email: "member@example.com" });
    mockHasAdminRole.mockResolvedValue(false);

    await expect(AdminDiscountsPage()).rejects.toThrow("NEXT_REDIRECT");
    expect(mockRedirect).toHaveBeenCalledWith("/admin");
    expect(mockGetScope).not.toHaveBeenCalled();
    expect(mockWhere).not.toHaveBeenCalled();
  });
});
