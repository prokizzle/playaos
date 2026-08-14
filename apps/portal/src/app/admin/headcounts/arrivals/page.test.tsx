import type { ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockSelect, mockGetActiveCampYear } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockSelect: vi.fn(),
  mockGetActiveCampYear: vi.fn(),
}));

vi.mock("next/link", () => ({
  default: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a>,
}));

vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children }: { children?: ReactNode }) => children ?? null,
  Card: ({ children }: { children?: ReactNode }) => children ?? null,
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mockRequireAdminContext,
}));

vi.mock("@playa-os/portal-data/queries/active-year", () => ({
  getActiveCampYear: mockGetActiveCampYear,
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { select: mockSelect },
}));

// Spy on the real `eq` so the exact (column, value) pairs a query composed with can be
// asserted by referential column equality, instead of string-matching the built SQL.
vi.mock("drizzle-orm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm")>();
  return { ...actual, eq: vi.fn(actual.eq) };
});

const { memberCampYears } = await import("@playa-os/db/schema");
const { eq } = await import("drizzle-orm");
const { default: ArrivalsHeadcountPage } = await import("./page");

function makeQuery(result: unknown[]) {
  const query = Promise.resolve(result) as Promise<unknown[]> & {
    from: ReturnType<typeof vi.fn>;
    where: ReturnType<typeof vi.fn>;
  };
  query.from = vi.fn().mockReturnValue(query);
  query.where = vi.fn().mockReturnValue(query);
  return query;
}

describe("ArrivalsHeadcountPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1" });
    mockGetActiveCampYear.mockResolvedValue(2026);
    mockSelect.mockImplementation(() => makeQuery([]));
  });

  it("scopes the camp-year query to attending members in the org's active camp year", async () => {
    await ArrivalsHeadcountPage();

    expect(mockGetActiveCampYear).toHaveBeenCalledWith("org-1");
    expect(vi.mocked(eq)).toHaveBeenCalledWith(memberCampYears.attendanceResponse, "attending");
    expect(vi.mocked(eq)).toHaveBeenCalledWith(memberCampYears.year, 2026);
  });
});
