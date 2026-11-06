import type { ReactNode } from "react";

import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRequireOrgContext,
  mockGetOrgName,
  mockGetActiveCampYear,
  mockSelect,
  mockGivebutterFindFirst,
  mockLegacyYearFindFirst,
} = vi.hoisted(() => ({
  mockRequireOrgContext: vi.fn(),
  mockGetOrgName: vi.fn(),
  mockGetActiveCampYear: vi.fn(),
  mockSelect: vi.fn(),
  mockGivebutterFindFirst: vi.fn(),
  mockLegacyYearFindFirst: vi.fn(),
}));

// The capability guard has its own tests (lib/event-features.test.ts); keep it inert here.
vi.mock("@/lib/event-features", () => ({ requireEventFeature: vi.fn() }));
vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: mockRequireOrgContext,
}));

vi.mock("@playa-os/portal-data/config/org-branding", () => ({
  getOrgName: mockGetOrgName,
}));

vi.mock("@playa-os/portal-data/queries/active-year", () => ({
  getActiveCampYear: mockGetActiveCampYear,
}));

vi.mock("@/lib/request-event-context", () => ({
  getRequestEventContext: vi.fn().mockResolvedValue({
    id: "event-1",
    name: "Burning Man 2027",
    status: "published",
    startDate: "2027-08-25",
  }),
}));

vi.mock("@playaos/ui-kit", () => ({
  Card: ({ children, title }: { children?: ReactNode; title?: string }) => (
    <section>
      {title ? <h2>{title}</h2> : null}
      {children}
    </section>
  ),
}));

vi.mock("@/components/payments/givebutter-widget", () => ({
  GivebutterWidget: () => null,
}));

function makeLimitChain(result: unknown[]) {
  const chain = {
    from: vi.fn().mockReturnThis(),
    innerJoin: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue(result),
  };
  return chain;
}

function makeWhereChain(result: unknown[]) {
  return {
    from: vi.fn().mockReturnThis(),
    innerJoin: vi.fn().mockReturnThis(),
    where: vi.fn().mockResolvedValue(result),
  };
}

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      givebutterIntegrations: {
        findFirst: (...args: unknown[]) => mockGivebutterFindFirst(...args),
      },
      legacyCampYearDetails: {
        findFirst: (...args: unknown[]) => mockLegacyYearFindFirst(...args),
      },
    },
    select: (...args: unknown[]) => mockSelect(...args),
  },
}));

const { default: PayRvFeesPage } = await import("./page");

function collectText(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(" ");
  if (typeof node === "object") {
    const el = node as { props?: { children?: unknown } };
    return collectText(el.props?.children);
  }
  return "";
}

describe("PayRvFeesPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireOrgContext.mockResolvedValue({ orgId: "org-1", profileId: "member-1" });
    mockGetOrgName.mockResolvedValue("Dusty Camp");
    mockGetActiveCampYear.mockResolvedValue(2025);
    mockGivebutterFindFirst.mockResolvedValue(null);
    mockLegacyYearFindFirst.mockResolvedValue(undefined);
    mockSelect.mockReset();
  });

  function queueSelects(paid: unknown[] = []) {
    const paidChain = makeLimitChain(paid);
    const widgetChain = makeWhereChain([]);
    mockSelect.mockReturnValueOnce(paidChain).mockReturnValueOnce(makeLimitChain([])).mockReturnValueOnce(widgetChain);
    return { paidChain, widgetChain };
  }

  function renderWhere(chain: { where: ReturnType<typeof vi.fn> }) {
    return new PgDialect().sqlToQuery(chain.where.mock.calls[0][0]);
  }

  it("uses the selected event for the page subtitle", async () => {
    queueSelects();
    const tree = await PayRvFeesPage();
    const text = collectText(tree);

    expect(mockGetOrgName).toHaveBeenCalledWith("org-1");
    expect(mockGetActiveCampYear).not.toHaveBeenCalled();
    expect(text.replace(/\s+/g, " ")).toContain("Pay your RV/trailer hookup fee for Dusty Camp Burning Man 2027");
  });

  it("reads only the selected event's rows for an event created after migration", async () => {
    const { paidChain, widgetChain } = queueSelects();

    await PayRvFeesPage();

    for (const chain of [paidChain, widgetChain]) {
      const { sql, params } = renderWhere(chain);
      expect(sql).not.toContain(`"event_id" is null`);
      expect(params).toContain("event-1");
    }
  });

  it("credits a legacy event-less RV payment from the year the main event was backfilled from", async () => {
    mockLegacyYearFindFirst.mockResolvedValue({ sourceYear: 2026 });
    const { paidChain, widgetChain } = queueSelects([{ id: "dues-legacy" }]);

    const text = collectText(await PayRvFeesPage());

    expect(text).toContain("Your RV placement fee is paid");
    for (const chain of [paidChain, widgetChain]) {
      const { sql, params } = renderWhere(chain);
      expect(sql).toMatch(/"event_id" is null and "[a-z_]+"\."year" = \$\d+/);
      expect(params).toEqual(expect.arrayContaining(["event-1", 2026]));
    }
  });
});
