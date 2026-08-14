import type { ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireOrgContext, mockGetOrgName, mockGetActiveCampYear, mockSelect, mockGivebutterFindFirst } =
  vi.hoisted(() => ({
    mockRequireOrgContext: vi.fn(),
    mockGetOrgName: vi.fn(),
    mockGetActiveCampYear: vi.fn(),
    mockSelect: vi.fn(),
    mockGivebutterFindFirst: vi.fn(),
  }));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: mockRequireOrgContext,
}));

vi.mock("@playa-os/portal-data/config/org-branding", () => ({
  getOrgName: mockGetOrgName,
}));

vi.mock("@playa-os/portal-data/queries/active-year", () => ({
  getActiveCampYear: mockGetActiveCampYear,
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
    where: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue(result),
  };
  return chain;
}

function makeWhereChain(result: unknown[]) {
  return {
    from: vi.fn().mockReturnThis(),
    where: vi.fn().mockResolvedValue(result),
  };
}

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      givebutterIntegrations: {
        findFirst: (...args: unknown[]) => mockGivebutterFindFirst(...args),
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
    mockSelect
      .mockReturnValueOnce(makeLimitChain([]))
      .mockReturnValueOnce(makeLimitChain([]))
      .mockReturnValueOnce(makeWhereChain([]));
  });

  it("uses getOrgName and getActiveCampYear for the page subtitle (not env branding or server clock)", async () => {
    const tree = await PayRvFeesPage();
    const text = collectText(tree);

    expect(mockGetOrgName).toHaveBeenCalledWith("org-1");
    expect(mockGetActiveCampYear).toHaveBeenCalledWith("org-1");
    expect(text.replace(/\s+/g, " ")).toContain("Pay your RV/trailer hookup fee for Dusty Camp 2025");
  });
});
