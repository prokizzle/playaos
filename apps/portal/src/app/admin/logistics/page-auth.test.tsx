import type { ReactNode } from "react";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockGetActiveYear, mockSelect } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockGetActiveYear: vi.fn(),
  mockSelect: vi.fn(),
}));

// The capability guard has its own tests (lib/event-features.test.ts); keep it inert here.
vi.mock("@/lib/event-features", () => ({ requireEventFeature: vi.fn() }));
vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: mockRequireAdminContext }));

vi.mock("@playa-os/portal-data/queries/active-year", () => ({ getActiveYear: mockGetActiveYear }));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { select: mockSelect },
}));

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

function makeQuery(result: unknown[]) {
  const query = Promise.resolve(result) as Promise<unknown[]> & {
    from: ReturnType<typeof vi.fn>;
    innerJoin: ReturnType<typeof vi.fn>;
    where: ReturnType<typeof vi.fn>;
    orderBy: ReturnType<typeof vi.fn>;
    limit: ReturnType<typeof vi.fn>;
  };
  query.from = vi.fn().mockReturnValue(query);
  query.innerJoin = vi.fn().mockReturnValue(query);
  query.where = vi.fn().mockReturnValue(query);
  query.orderBy = vi.fn().mockReturnValue(query);
  query.limit = vi.fn().mockReturnValue(query);
  return query;
}

function queueSelects(results: unknown[][]) {
  let index = 0;
  mockSelect.mockImplementation(() => {
    const result = results[index];
    if (result === undefined) {
      throw new Error(`Unexpected dbAdmin.select() call ${index + 1}`);
    }
    index += 1;
    return makeQuery(result);
  });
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

describe("admin logistics page gates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-01T12:00:00Z"));
    mockSelect.mockReset();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1" });
    mockGetActiveYear.mockResolvedValue(null);
    queueSelects([]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("gates entry with requireAdminContext (§V.V2)", async () => {
    await LogisticsPage();
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
  });

  it("calls requireAdminContext BEFORE getActiveYear (ordering)", async () => {
    await LogisticsPage();
    const ctxOrder = mockRequireAdminContext.mock.invocationCallOrder[0];
    const yearOrder = mockGetActiveYear.mock.invocationCallOrder[0];
    expect(ctxOrder).toBeLessThan(yearOrder);
  });

  it("renders no-active-year empty state when getActiveYear returns null (§V.V3)", async () => {
    mockGetActiveYear.mockResolvedValueOnce(null);
    const tree = await LogisticsPage();
    expect(collectText(tree)).toContain("No active camp year");
    expect(mockSelect).not.toHaveBeenCalled();
  });

  it("renders active-year headcount views even when the camp year is not the server year", async () => {
    const activeCampYear = 2037;
    mockGetActiveYear.mockResolvedValueOnce({ year: activeCampYear });
    queueSelects([
      [
        {
          dateValue: `${activeCampYear}-08-29`,
          totalPresent: 47,
          projectedPresent: 52,
          vegans: 5,
          vegetarians: 8,
          glutenFree: 3,
          dairyFree: 2,
          nutAllergies: 1,
        },
      ],
      [],
      [{ sapCount: 9, confirmedBuildWeek: 6 }],
      [{ strikeCrewCount: 7 }],
      [{ size: "XL", count: 4 }],
      [{ count: 1 }],
      [{ totalAllocated: 12 }],
      [{ count: 5 }],
      [{ count: 2 }],
      [],
      [],
    ]);

    const tree = await LogisticsPage();
    const text = collectText(tree);

    expect(text).toContain("Peak Attendance 47");
    // Daily census table gains a projected_present column (PLA-1064) — the confirmed
    // total (47) stays under its own label; assert 52 renders specifically under the
    // new "Projected" header, not just that "52" appears anywhere on the page.
    expect(text).toMatch(/Projected[\s\S]*52/);
    expect(text).toContain("Build Week 9 6 confirmed");
    expect(text).toContain("Strike Crew 7");
    expect(text).toMatch(/T-Shirt Order[\s\S]*XL\s+4/);
  });

  it("groups shelter occupancy rows into per-type summary cards with an occupant drill-down (PLA-216)", async () => {
    mockGetActiveYear.mockResolvedValueOnce({ year: 2037 });
    queueSelects([
      [],
      [],
      [],
      [],
      [],
      [],
      [],
      [],
      [],
      [],
      [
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
      ],
    ]);

    const tree = await LogisticsPage();
    const text = collectText(tree);

    expect(text).toContain("Shelters 2");
    expect(text).toContain("Camp RV");
    expect(text).toContain("Occupants: Alice, Bob");
    expect(text).toContain("Camp Tent");
    expect(text).toContain("No occupants");
  });

  it("collapses drill tables by default and lists them in a sticky section index (PLA-1118)", async () => {
    mockGetActiveYear.mockResolvedValueOnce({ year: 2037 });
    queueSelects([[], [], [], [], [], [{ count: 4 }], [], [], [{ count: 2 }], [], []]);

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

  it("counts overcrowded shelters as the Shelters section alert", async () => {
    mockGetActiveYear.mockResolvedValueOnce({ year: 2037 });
    queueSelects([
      [],
      [],
      [],
      [],
      [],
      [],
      [],
      [],
      [],
      [],
      [
        {
          shelterId: "s-1",
          shelterName: "Packed RV",
          shelterType: "rv",
          maxOccupants: 2,
          ownerName: "Alice",
          members: ["Alice", "Bob", "Cara"],
          occupantCount: 3,
        },
      ],
    ]);

    const tree = await LogisticsPage();
    const index = findByType(tree, "StickySectionIndex");
    expect(index?.props?.sections).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: "shelters", alertCount: 1 })]),
    );
  });

  it("does not count occupied shelters with unknown maxOccupants as overcrowded", async () => {
    mockGetActiveYear.mockResolvedValueOnce({ year: 2037 });
    queueSelects([
      [],
      [],
      [],
      [],
      [],
      [],
      [],
      [],
      [],
      [],
      [
        {
          shelterId: "s-1",
          shelterName: "Unknown cap",
          shelterType: "rv",
          maxOccupants: null,
          ownerName: "Alice",
          members: ["Alice"],
          occupantCount: 1,
        },
      ],
    ]);

    const tree = await LogisticsPage();
    const index = findByType(tree, "StickySectionIndex");
    expect(index?.props?.sections).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: "shelters", alertCount: 0 })]),
    );
  });
});
