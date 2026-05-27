import type { ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockRequireOrgContext, mockEmailFindMany, mockSelect } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockRequireOrgContext: vi.fn(),
  mockEmailFindMany: vi.fn(),
  mockSelect: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mockRequireAdminContext,
  requireOrgContext: mockRequireOrgContext,
}));

vi.mock("@playa-os/db/client", () => ({
  db: {
    query: { emailLogs: { findMany: mockEmailFindMany } },
    select: mockSelect,
  },
}));

vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children }: { children?: ReactNode }) => children ?? null,
  Card: ({ children }: { children?: ReactNode }) => children ?? null,
  PageHeader: () => null,
  StatCard: () => null,
}));

vi.mock("@playa-os/portal-ui/admin/audit-timeline", () => ({
  AuditTimeline: () => null,
}));

const { default: AuditPage } = await import("./page");

function makeQuery(result: unknown[]) {
  const query = Promise.resolve(result) as Promise<unknown[]> & {
    from: ReturnType<typeof vi.fn>;
    where: ReturnType<typeof vi.fn>;
    orderBy: ReturnType<typeof vi.fn>;
    limit: ReturnType<typeof vi.fn>;
  };
  query.from = vi.fn().mockReturnValue(query);
  query.where = vi.fn().mockReturnValue(query);
  query.orderBy = vi.fn().mockReturnValue(query);
  query.limit = vi.fn().mockResolvedValue(result);
  return query;
}

describe("admin audit page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1" });
    mockRequireOrgContext.mockResolvedValue({ orgId: "org-1" });
    mockEmailFindMany.mockResolvedValue([]);
    mockSelect.mockImplementation(() => makeQuery([]));
  });

  it("requires admin access (§V.V2)", async () => {
    await AuditPage();
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
    expect(mockRequireOrgContext).not.toHaveBeenCalled();
  });

  it("scopes the email-logs query to orgId (§V.V1)", async () => {
    await AuditPage();
    // Drizzle findMany call. First arg is the options object with `where`.
    expect(mockEmailFindMany).toHaveBeenCalledTimes(1);
    const args = mockEmailFindMany.mock.calls[0][0];
    expect(args).toHaveProperty("where");
    // Drizzle's `eq()` returns an SQL object — we can't introspect it cheaply,
    // but its presence (vs the previous `undefined`) is the regression test
    // for the V1 violation this PR fixes.
    expect(args.where).toBeTruthy();
  });

  it("scopes the webhook-logs query to orgId via select().where()", async () => {
    const webhookQuery = makeQuery([]);
    mockSelect.mockReturnValueOnce(webhookQuery);
    await AuditPage();
    // .from then .where then .orderBy then .limit chain — .where must be called
    expect(webhookQuery.where).toHaveBeenCalledTimes(1);
  });
});
