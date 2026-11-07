import type { ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import type { LogisticsData } from "./logistics-data";

const h = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockHasAdminRole: vi.fn(),
  mockGetScope: vi.fn(),
  mockRequireFeature: vi.fn(),
  mockLoad: vi.fn(),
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
// The capability guard has its own tests (lib/event-features.test.ts); keep it inert here.
vi.mock("@/lib/event-features", () => ({ requireEventFeatureInScope: h.mockRequireFeature }));
vi.mock("@/lib/request-event-scope", () => ({ getRequestEventScope: h.mockGetScope }));
vi.mock("@/components/admin-scope-unavailable", () => ({
  AdminScopeUnavailable: function AdminScopeUnavailable() {
    return null;
  },
}));
vi.mock("./logistics-data", () => ({ loadLogisticsData: h.mockLoad }));

vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children }: { children?: ReactNode }) => children ?? null,
  Card: ({ children, title }: { children?: ReactNode; title?: ReactNode }) => (
    <section>
      {title}
      {children}
    </section>
  ),
  PageHeader: () => null,
  StatCard: ({ label, value, sub }: { label?: ReactNode; value?: ReactNode; sub?: ReactNode }) => (
    <article>
      {label} {value} {sub}
    </article>
  ),
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));

const { default: LogisticsPage } = await import("./page");

const ADMIN = { orgId: "org-1", profileId: "admin-1", role: "admin" };
const EVENT_SCOPE = { kind: "event", event: { id: "event-a", name: "Burn 2026" }, year: 2026 };
const ANNUAL_SCOPE = { kind: "annual", year: 2037 };

function data(overrides: Partial<LogisticsData> = {}): LogisticsData {
  return {
    daily: [],
    rvAmperage: [],
    buildWeek: { count: 0, confirmed: 0 },
    strikeCrewCount: 0,
    tshirtSizes: [],
    unsureDateCount: 0,
    sap: { allocated: 0, assigned: 0 },
    ticketGapCount: 0,
    shelterTypeSummaries: [],
    ...overrides,
  };
}

function shelterSummaries(rows: LogisticsData["shelterTypeSummaries"][number]["shelters"]) {
  const types = [...new Set(rows.map((r) => r.shelterType ?? "other"))];
  return types.map((type) => {
    const shelters = rows.filter((r) => (r.shelterType ?? "other") === type);
    return {
      type,
      shelterCount: shelters.length,
      occupantCount: shelters.reduce((sum, s) => sum + (s.occupantCount ?? 0), 0),
      shelters,
    };
  });
}

function hrefs(node: unknown, out: string[] = []): string[] {
  if (node == null || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    for (const child of node) hrefs(child, out);
    return out;
  }
  const el = node as { props?: { href?: unknown; children?: unknown } };
  if (typeof el.props?.href === "string") out.push(el.props.href);
  return hrefs(el.props?.children, out);
}

function findByType(node: unknown, typeName: string): { props?: Record<string, unknown> } | null {
  if (node == null || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findByType(child, typeName);
      if (found) return found;
    }
    return null;
  }
  const el = node as { type?: { name?: string } | string; props?: { children?: unknown } };
  const name = typeof el.type === "function" ? el.type.name : el.type;
  if (name === typeName) return el;
  return findByType(el.props?.children, typeName);
}

function collectText(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(" ");
  if (typeof node === "object") {
    const el = node as {
      props?: { children?: unknown; label?: unknown; sub?: unknown; title?: unknown; value?: unknown };
    };
    return collectText([el.props?.title, el.props?.label, el.props?.value, el.props?.sub, el.props?.children]);
  }
  return "";
}

describe("admin logistics page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.mockRequireAdminContext.mockResolvedValue(ADMIN);
    h.mockHasAdminRole.mockResolvedValue(true);
    h.mockGetScope.mockResolvedValue(EVENT_SCOPE);
    h.mockRequireFeature.mockResolvedValue(undefined);
    h.mockLoad.mockResolvedValue(data());
  });

  describe("gate", () => {
    it("redirects a caller without the operations role before resolving any scope", async () => {
      h.mockRequireAdminContext.mockResolvedValueOnce({ orgId: "org-1", profileId: "delegate-1", role: "member" });
      h.mockHasAdminRole.mockResolvedValueOnce(false);

      await expect(LogisticsPage()).rejects.toThrow("NEXT_REDIRECT /admin");
      expect(h.mockHasAdminRole).toHaveBeenCalledWith("operations");
      expect(h.mockGetScope).not.toHaveBeenCalled();
      expect(h.mockLoad).not.toHaveBeenCalled();
    });

    it("scopes an operations delegate as an admin of their own org", async () => {
      h.mockRequireAdminContext.mockResolvedValueOnce({ orgId: "org-1", profileId: "delegate-1", role: "member" });

      await LogisticsPage();

      expect(h.mockGetScope).toHaveBeenCalledWith({ orgId: "org-1", profileId: "delegate-1", role: "admin" }, "manage");
      expect(h.mockLoad).toHaveBeenCalledWith("org-1", EVENT_SCOPE);
    });

    it("passes an org admin through unchanged", async () => {
      await LogisticsPage();
      expect(h.mockGetScope).toHaveBeenCalledWith(ADMIN, "manage");
    });

    it("checks the ShelterManagement feature for the scope it renders", async () => {
      await LogisticsPage();
      expect(h.mockRequireFeature).toHaveBeenCalledWith("ShelterManagement", "org-1", "event-a");

      h.mockGetScope.mockResolvedValueOnce(ANNUAL_SCOPE);
      await LogisticsPage();
      expect(h.mockRequireFeature).toHaveBeenLastCalledWith("ShelterManagement", "org-1", null);
    });
  });

  describe("scope", () => {
    it("renders the event-required notice without loading data", async () => {
      const scope = { kind: "event_required", year: 2026, candidates: [] };
      h.mockGetScope.mockResolvedValueOnce(scope);

      const tree = await LogisticsPage();
      const notice = findByType(tree, "AdminScopeUnavailable");

      expect(notice?.props).toEqual(expect.objectContaining({ scope, action: "/admin/logistics" }));
      expect(h.mockLoad).not.toHaveBeenCalled();
    });

    it("hands year_required to the shared notice too", async () => {
      const scope = { kind: "year_required", reason: "no_active_year" };
      h.mockGetScope.mockResolvedValueOnce(scope);

      const tree = await LogisticsPage();

      expect(findByType(tree, "AdminScopeUnavailable")?.props).toEqual(expect.objectContaining({ scope }));
      expect(h.mockLoad).not.toHaveBeenCalled();
    });

    it("renders the selected event's numbers and carries the event to child pages", async () => {
      h.mockLoad.mockResolvedValueOnce(
        data({
          buildWeek: { count: 9, confirmed: 6 },
          strikeCrewCount: 7,
          sap: { allocated: 12, assigned: 5 },
          unsureDateCount: 1,
          ticketGapCount: 2,
        }),
      );

      const tree = await LogisticsPage();
      const text = collectText(tree);

      expect(h.mockLoad).toHaveBeenCalledWith("org-1", EVENT_SCOPE);
      expect(text).toContain("Headcounts and logistics for Burn 2026");
      expect(text).toContain("Build Week 9 6 confirmed");
      expect(text).toContain("Strike Crew 7");
      expect(text).toContain("SAPs 5 / 12 7 remaining");
      expect(text).toContain("Unsure Dates 1");
      expect(text).toContain("Ticket Gap 2");
      expect(hrefs(tree)).toEqual(
        expect.arrayContaining(["/admin/logistics/unsure-dates?eventId=event-a", "/admin/tickets?eventId=event-a"]),
      );
      // /admin/sap is annual-only until playa-0i3qp.11.2.12, so the event SAP card links nowhere.
      expect(hrefs(tree).some((href) => href.startsWith("/admin/sap"))).toBe(false);
    });

    it("renders the annual scope with plain child links", async () => {
      h.mockGetScope.mockResolvedValueOnce(ANNUAL_SCOPE);
      h.mockLoad.mockResolvedValueOnce(
        data({
          daily: [
            {
              dateValue: "2037-08-29",
              totalPresent: 47,
              projectedPresent: 52,
              vegans: 5,
              vegetarians: 8,
              glutenFree: 3,
              dairyFree: 2,
              nutAllergies: 1,
            },
          ],
          tshirtSizes: [{ size: "XL", count: 4 }],
        }),
      );

      const tree = await LogisticsPage();
      const text = collectText(tree);

      expect(h.mockLoad).toHaveBeenCalledWith("org-1", ANNUAL_SCOPE);
      expect(text).toContain("Peak Attendance 47");
      // The projected column (PLA-1064) renders 52 under its own header.
      expect(text).toMatch(/Projected[\s\S]*52/);
      expect(text).toMatch(/T-Shirt Order[\s\S]*XL\s+4/);
      expect(hrefs(tree)).toEqual(
        expect.arrayContaining(["/admin/sap", "/admin/logistics/unsure-dates", "/admin/tickets"]),
      );
    });
  });

  it("renders per-type shelter cards with an occupant drill-down (PLA-216)", async () => {
    h.mockLoad.mockResolvedValueOnce(
      data({
        shelterTypeSummaries: shelterSummaries([
          {
            shelterId: "s-1",
            shelterName: "Camp RV",
            shelterType: "rv",
            maxOccupants: 4,
            ownerName: "Alice",
            members: ["Alice", "Bob"],
            occupantCount: 2,
          },
          {
            shelterId: "s-2",
            shelterName: "Camp Tent",
            shelterType: "tent",
            maxOccupants: 2,
            ownerName: null,
            members: [],
            occupantCount: 0,
          },
        ]),
      }),
    );

    const text = collectText(await LogisticsPage());

    expect(text).toContain("Shelters 2");
    expect(text).toContain("Camp RV");
    expect(text).toContain("Occupants: Alice, Bob");
    expect(text).toContain("Camp Tent");
    expect(text).toContain("No occupants");
  });

  it("collapses drill tables by default and lists them in a sticky section index (PLA-1118)", async () => {
    h.mockLoad.mockResolvedValueOnce(data({ unsureDateCount: 4, ticketGapCount: 2 }));

    const tree = await LogisticsPage();
    const index = findByType(tree, "StickySectionIndex");
    const census = findByType(tree, "CollapsibleSection");

    expect(index?.props?.sections).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "overview", label: "Overview", alertCount: 6 }),
        expect.objectContaining({ id: "census", label: "Daily census" }),
        expect.objectContaining({ id: "shelters", label: "Shelters" }),
      ]),
    );
    expect(census?.props).toEqual(expect.objectContaining({ id: "census", title: "Daily Census & Dietary Breakdown" }));
  });

  it("counts overcrowded shelters as the Shelters section alert, ignoring unknown capacity", async () => {
    h.mockLoad.mockResolvedValueOnce(
      data({
        shelterTypeSummaries: shelterSummaries([
          {
            shelterId: "s-1",
            shelterName: "Packed RV",
            shelterType: "rv",
            maxOccupants: 2,
            ownerName: "Alice",
            members: ["Alice", "Bob", "Cara"],
            occupantCount: 3,
          },
          {
            shelterId: "s-2",
            shelterName: "Unknown cap",
            shelterType: "rv",
            maxOccupants: null,
            ownerName: "Dan",
            members: ["Dan"],
            occupantCount: 1,
          },
        ]),
      }),
    );

    const index = findByType(await LogisticsPage(), "StickySectionIndex");
    expect(index?.props?.sections).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: "shelters", alertCount: 1 })]),
    );
  });
});
