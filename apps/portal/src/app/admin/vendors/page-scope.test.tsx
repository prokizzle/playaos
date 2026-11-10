import type { ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

/**
 * ADR-132 scope for the admin vendor pages: reads follow the request's event (or the annual path),
 * every form binds the rendered scope token, and unrenderable scopes render a notice or 404.
 */

const { mockEventSummary, selectResults, selectWheres, captured } = vi.hoisted(() => ({
  mockEventSummary: vi.fn(),
  selectResults: new Map<string, unknown[]>(),
  selectWheres: new Map<string, unknown[]>(),
  captured: [] as Array<{ name: string; props: Record<string, unknown> }>,
}));

vi.mock("drizzle-orm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm")>();
  const col = (column: unknown) => {
    const c = column as { name: string; table: Parameters<typeof actual.getTableName>[0] };
    return `${actual.getTableName(c.table)}.${c.name}`;
  };
  return {
    ...actual,
    and: (...conditions: unknown[]) => ({ and: conditions.filter(Boolean) }),
    eq: (column: unknown, value: unknown) => ({ eq: [col(column), value] }),
    isNull: (column: unknown) => ({ isNull: col(column) }),
    inArray: (column: unknown, values: unknown) => ({ inArray: [col(column), values] }),
    asc: (column: unknown) => ({ asc: col(column) }),
  };
});

vi.mock("@playa-os/db/client", async () => {
  const { getTableName } = await vi.importActual<typeof import("drizzle-orm")>("drizzle-orm");
  return {
    dbAdmin: {
      select: () => ({
        from: (table: Parameters<typeof getTableName>[0]) => ({
          where: (where: unknown) => {
            const name = getTableName(table);
            selectWheres.set(name, [...(selectWheres.get(name) ?? []), where]);
            const rows = Promise.resolve(selectResults.get(name) ?? []);
            return Object.assign(rows, { orderBy: () => rows, limit: () => rows });
          },
        }),
      }),
    },
  };
});
vi.mock("@playa-os/db", () => ({ getEventVendorPaymentSummary: mockEventSummary }));

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: vi.fn(),
}));
vi.mock("next/link", () => ({ default: ({ children }: { children?: ReactNode }) => children ?? null }));
vi.mock("@playa-os/portal-auth/context", () => ({ requireOrgContext: vi.fn() }));
vi.mock("@playa-os/portal-auth/roles", () => ({ hasAdminRole: vi.fn() }));
vi.mock("@/lib/event-features", () => ({ requireEventFeatureInScope: vi.fn() }));
vi.mock("@/lib/request-event-scope", () => ({
  getRequestEventScope: vi.fn(),
  eventScopeToken: (scope: { kind: string; year: number; event?: { id: string } }) =>
    scope.kind === "event" ? scope.event?.id : `annual:${scope.year}`,
}));
vi.mock("./actions", () => ({
  createVendor: vi.fn(),
  createPayment: vi.fn(),
  deleteVendor: vi.fn(),
  updatePayment: vi.fn(),
  updatePaymentStatus: vi.fn(),
  updateVendor: vi.fn(),
  upsertVendorQuote: vi.fn(),
}));

/** A mocked component that records its props and renders its children (or a marker). */
function capture(name: string) {
  return (props: Record<string, unknown>) => {
    captured.push({ name, props });
    return { props: { children: (props.children as unknown) ?? `${name}` } };
  };
}

vi.mock("@playaos/ui-kit", () => ({
  Card: ({ children }: { children?: ReactNode }) => children ?? null,
  StatCard: capture("StatCard"),
  Button: ({ children }: { children?: ReactNode }) => children ?? null,
}));
vi.mock("@/components/event-required-notice", () => ({
  EventRequiredNotice: (props: { year: number; action: string }) => ({
    props: { children: `EventRequiredNotice ${props.year} ${props.action}` },
  }),
}));
vi.mock("./vendor-filters", () => ({ VendorFilters: capture("VendorFilters") }));
vi.mock("./vendor-form", () => ({ VendorForm: capture("VendorForm") }));
vi.mock("./vendors-table", () => ({ VendorsTable: capture("VendorsTable") }));
vi.mock("./vendor-card", () => ({ VendorCard: capture("VendorCard") }));
vi.mock("./payment-form", () => ({ PaymentForm: capture("PaymentForm") }));
vi.mock("./payment-row", () => ({ PaymentRow: capture("PaymentRow") }));
vi.mock("./[id]/quote-editor", () => ({ QuoteEditor: capture("QuoteEditor") }));

const { default: AdminVendorsPage, VendorsContent } = await import("./page");
const { default: VendorDetailPage, VendorDetailContent } = await import("./[id]/page");
const { redirect } = await import("next/navigation");
const { requireOrgContext } = await import("@playa-os/portal-auth/context");
const { hasAdminRole } = await import("@playa-os/portal-auth/roles");
const { getRequestEventScope } = await import("@/lib/request-event-scope");
const { requireEventFeatureInScope } = await import("@/lib/event-features");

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

/** Flatten a predicate tree into readable leaves. */
function leaves(node: unknown): string[] {
  if (node == null || typeof node !== "object") return [];
  const n = node as Record<string, unknown>;
  if (Array.isArray(n.and)) return n.and.flatMap(leaves);
  if (Array.isArray(n.eq)) return [`${n.eq[0]} = ${String(n.eq[1])}`];
  if (typeof n.isNull === "string") return [`${n.isNull} IS NULL`];
  if (Array.isArray(n.inArray)) return [`${n.inArray[0]} IN`];
  return [];
}

function propsOf(name: string) {
  return captured.filter((c) => c.name === name).map((c) => c.props);
}

const actor = { orgId: "org-1", profileId: "admin-1", role: "admin" };
const scopeA = eventScopeFixture(
  { id: "event-a", name: "First 2030", slug: "first-2030", startDate: "2030-06-01" },
  2030,
);
const annual2030 = { kind: "annual" as const, year: 2030 };
const vendorRow = { id: "vendor-1", name: "Power Co", vendorType: "contractor", serviceType: "power" };

beforeEach(() => {
  vi.clearAllMocks();
  captured.length = 0;
  selectResults.clear();
  selectWheres.clear();
  mockEventSummary.mockResolvedValue([]);
  vi.mocked(redirect).mockReset();
  vi.mocked(redirect).mockImplementation(() => {
    throw new Error("NEXT_REDIRECT");
  });
  vi.mocked(hasAdminRole).mockReset();
  vi.mocked(requireOrgContext).mockReset();
  vi.mocked(getRequestEventScope).mockReset();
  vi.mocked(requireEventFeatureInScope).mockReset();
});

describe("admin vendors list scope (ADR-132)", () => {
  it("renders EventRequiredNotice for an ambiguous year without reading vendors", async () => {
    const scope = { kind: "event_required" as const, year: 2030, candidates: [] };
    const tree = await render(await VendorsContent({ actor, scope, typeFilter: "all" }));
    expect(collectText(tree)).toContain("EventRequiredNotice 2030 /admin/vendors");
    expect(selectWheres.size).toBe(0);
  });

  it("404s an event the actor cannot use", async () => {
    await expect(
      render(await VendorsContent({ actor, scope: { kind: "event_not_found" }, typeFilter: "all" })),
    ).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("shows a setup message when no year is configured", async () => {
    const scope = { kind: "year_required" as const, reason: "no_active_year" as const };
    const tree = await render(await VendorsContent({ actor, scope, typeFilter: "all" }));
    expect(collectText(tree)).toContain("No active camp year");
  });

  it("reads A's quotes and A's payment summary only, so same-year B rows never count", async () => {
    selectResults.set("vendors", [vendorRow]);
    selectResults.set("vendor_quotes", [{ vendorId: "vendor-1", quoteAmount: "1000" }]);
    mockEventSummary.mockResolvedValue([
      {
        vendorId: "vendor-1",
        paidAmount: "300",
        outstandingAmount: "200",
        paidCount: 1,
        pendingCount: 1,
        overdueCount: 0,
      },
    ]);

    await render(await VendorsContent({ actor, scope: scopeA, typeFilter: "all" }));

    expect(mockEventSummary).toHaveBeenCalledWith("org-1", "event-a");
    // No raw payment read: the event summary is the only payment source on the event path.
    expect(selectWheres.has("vendor_payments")).toBe(false);
    expect(leaves(selectWheres.get("vendor_quotes")?.[0])).toEqual([
      "vendor_quotes.org_id = org-1",
      "vendor_quotes.vendor_id IN",
      "vendor_quotes.event_id = event-a",
    ]);
    // The roster is the event's year.
    expect(leaves(selectWheres.get("vendors")?.[0])).toEqual(["vendors.year = 2030", "vendors.org_id = org-1"]);

    const [table] = propsOf("VendorsTable");
    expect(table?.vendors).toEqual([
      expect.objectContaining({
        id: "vendor-1",
        href: "/admin/vendors/vendor-1?eventId=event-a",
        quote_amount: 1000,
        total_paid: 300,
        total_due: 200,
        percent_paid: 30,
        payment_count: 2,
      }),
    ]);
    expect(propsOf("VendorForm")[0]?.scope).toBe("event-a");
  });

  it("keeps an org with no event on the year's event-less quotes and payments", async () => {
    selectResults.set("vendors", [vendorRow]);
    selectResults.set("vendor_payments", [
      { vendorId: "vendor-1", amount: "50", status: "paid" },
      { vendorId: "vendor-1", amount: "25", status: "overdue" },
      { vendorId: "vendor-1", amount: "99", status: "cancelled" },
    ]);

    await render(await VendorsContent({ actor, scope: annual2030, typeFilter: "all" }));

    expect(mockEventSummary).not.toHaveBeenCalled();
    expect(leaves(selectWheres.get("vendor_quotes")?.[0])).toEqual(
      expect.arrayContaining(["vendor_quotes.year = 2030", "vendor_quotes.event_id IS NULL"]),
    );
    expect(leaves(selectWheres.get("vendor_payments")?.[0])).toEqual(
      expect.arrayContaining(["vendor_payments.org_id = org-1", "vendor_payments.event_id IS NULL"]),
    );
    const [table] = propsOf("VendorsTable");
    expect(table?.vendors).toEqual([
      expect.objectContaining({
        href: "/admin/vendors/vendor-1",
        total_paid: 50,
        total_due: 25,
        has_overdue: true,
        payment_count: 2,
      }),
    ]);
    expect(propsOf("VendorForm")[0]?.scope).toBe("annual:2030");
  });
});

describe("admin vendor detail scope (ADR-132)", () => {
  const vendor = {
    id: "vendor-1",
    name: "Power Co",
    year: 2030,
    contactName: null,
    contactEmail: null,
    contactPhone: null,
    serviceType: "power",
    contractUrl: null,
    notes: null,
    vendorType: "contractor",
    website: null,
    onPlayaAddress: null,
  };

  it("renders EventRequiredNotice back to this vendor for an ambiguous year", async () => {
    const scope = { kind: "event_required" as const, year: 2030, candidates: [] };
    const tree = await render(await VendorDetailContent({ actor, vendorId: "vendor-1", scope }));
    expect(collectText(tree)).toContain("EventRequiredNotice 2030 /admin/vendors/vendor-1");
    expect(selectWheres.size).toBe(0);
  });

  it("404s a vendor outside the scope's year roster", async () => {
    selectResults.set("vendors", []);
    const load = async () => render(await VendorDetailContent({ actor, vendorId: "vendor-2026", scope: scopeA }));
    await expect(load()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(leaves(selectWheres.get("vendors")?.[0])).toEqual([
      "vendors.id = vendor-2026",
      "vendors.org_id = org-1",
      "vendors.year = 2030",
    ]);
  });

  it("reads A's quote and payments and binds A's token into every form", async () => {
    selectResults.set("vendors", [vendor]);
    selectResults.set("vendor_payments", [
      { id: "pay-1", amount: "10", description: null, dueDate: null, paidDate: null, status: "pending" },
    ]);

    await render(await VendorDetailContent({ actor, vendorId: "vendor-1", scope: scopeA }));

    expect(leaves(selectWheres.get("vendor_quotes")?.[0])).toEqual([
      "vendor_quotes.vendor_id = vendor-1",
      "vendor_quotes.org_id = org-1",
      "vendor_quotes.event_id = event-a",
    ]);
    expect(leaves(selectWheres.get("vendor_payments")?.[0])).toEqual([
      "vendor_payments.vendor_id = vendor-1",
      "vendor_payments.org_id = org-1",
      "vendor_payments.event_id = event-a",
    ]);
    for (const name of ["QuoteEditor", "VendorCard", "PaymentForm", "PaymentRow"]) {
      expect(propsOf(name).map((p) => p.scope)).toEqual(["event-a"]);
    }
    expect(propsOf("QuoteEditor")[0]?.year).toBe(2030);
  });

  it("reads the year's event-less quote and payments on the annual path", async () => {
    selectResults.set("vendors", [vendor]);

    await render(await VendorDetailContent({ actor, vendorId: "vendor-1", scope: annual2030 }));

    expect(leaves(selectWheres.get("vendor_quotes")?.[0])).toEqual(
      expect.arrayContaining(["vendor_quotes.year = 2030", "vendor_quotes.event_id IS NULL"]),
    );
    expect(leaves(selectWheres.get("vendor_payments")?.[0])).toEqual(
      expect.arrayContaining(["vendor_payments.event_id IS NULL"]),
    );
    expect(propsOf("VendorCard")[0]?.scope).toBe("annual:2030");
  });
});

describe("finance delegate gate on the vendor pages", () => {
  const delegateCtx = { orgId: "org-1", profileId: "delegate-1", role: "member" };
  const pages = [
    {
      name: "list",
      load: () => AdminVendorsPage({ searchParams: Promise.resolve({}) }),
    },
    {
      name: "detail",
      load: () => VendorDetailPage({ params: Promise.resolve({ id: "vendor-1" }) }),
    },
  ];

  for (const page of pages) {
    it(`scopes a finance delegate on the ${page.name} page as an admin of their own org`, async () => {
      vi.mocked(hasAdminRole).mockResolvedValue(true);
      vi.mocked(requireOrgContext).mockResolvedValue(delegateCtx as never);
      vi.mocked(getRequestEventScope).mockResolvedValue(scopeA as never);

      const element = (await page.load()) as { props: { actor: unknown; scope: unknown } };

      expect(hasAdminRole).toHaveBeenCalledWith("finance");
      expect(redirect).not.toHaveBeenCalled();
      expect(getRequestEventScope).toHaveBeenCalledTimes(1);
      expect(getRequestEventScope).toHaveBeenCalledWith(
        { orgId: "org-1", profileId: "delegate-1", role: "admin" },
        "manage",
      );
      expect(requireEventFeatureInScope).toHaveBeenCalledWith("VendorManagement", "org-1", "event-a");
      expect(element.props.actor).toEqual({ orgId: "org-1", profileId: "delegate-1", role: "admin" });
      expect(element.props.scope).toBe(scopeA);
    });

    it(`redirects a plain member away from the ${page.name} page before any scope or DB read`, async () => {
      vi.mocked(hasAdminRole).mockResolvedValue(false);
      vi.mocked(requireOrgContext).mockResolvedValue(delegateCtx as never);

      await expect(page.load()).rejects.toThrow("NEXT_REDIRECT");

      expect(redirect).toHaveBeenCalledWith("/admin");
      expect(getRequestEventScope).not.toHaveBeenCalled();
      expect(requireEventFeatureInScope).not.toHaveBeenCalled();
      expect(selectWheres.size).toBe(0);
      expect(mockEventSummary).not.toHaveBeenCalled();
    });
  }
});
