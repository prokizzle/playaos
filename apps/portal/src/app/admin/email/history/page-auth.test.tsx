import type { ReactNode } from "react";

import { render, screen } from "@testing-library/react";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockGetRequestEventScope, mockScopeUnavailable, mockSelect, where } = vi.hoisted(
  () => ({
    mockRequireAdminContext: vi.fn(),
    mockGetRequestEventScope: vi.fn(),
    mockScopeUnavailable: vi.fn(() => null),
    mockSelect: vi.fn(),
    where: [] as unknown[],
  }),
);

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: mockRequireAdminContext }));
vi.mock("@/lib/delegated-event-scope", () => ({ delegatedScopeActor: (actor: unknown) => actor }));
vi.mock("@/lib/request-event-scope", () => ({ getRequestEventScope: mockGetRequestEventScope }));
vi.mock("@/components/admin-scope-unavailable", () => ({ AdminScopeUnavailable: mockScopeUnavailable }));

vi.mock("@playa-os/db/client", () => ({ dbAdmin: { select: mockSelect } }));

vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children }: { children?: ReactNode }) => children ?? null,
  Card: ({ children }: { children?: ReactNode }) => children ?? null,
  PageHeader: () => null,
  StatCard: () => null,
}));

const { default: EmailHistoryPage } = await import("./page");

type Node = { type: unknown; props: { children?: unknown; [key: string]: unknown } };

function propsOf(tree: unknown, type: unknown): Record<string, unknown> | undefined {
  if (!tree || typeof tree !== "object") return undefined;
  if (Array.isArray(tree)) {
    for (const child of tree) {
      const found = propsOf(child, type);
      if (found) return found;
    }
    return undefined;
  }
  const node = tree as Node;
  if (node.type === type) return node.props;
  return propsOf(node.props?.children, type);
}

/** The first broadcasts query: its details lookup (the stats read is bounded by its ids). */
function selectBroadcasts(rows: unknown[][]) {
  mockSelect.mockImplementation(() => {
    const chain = {
      from: () => chain,
      leftJoin: () => chain,
      where: async (condition: unknown) => {
        where.push(condition);
        return rows.shift() ?? [];
      },
    };
    return chain;
  });
}

const dialect = new PgDialect();

describe("admin email history page event scope (playa-0i3qp.11.2.16)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    where.length = 0;
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" });
    mockSelect.mockImplementation(() => {
      throw new Error("db should not be touched before the scope renders");
    });
  });

  it("gates on admin before resolving the scope", async () => {
    mockGetRequestEventScope.mockResolvedValue({ kind: "year_required", reason: "no_active_year" });
    await EmailHistoryPage();
    expect(mockRequireAdminContext.mock.invocationCallOrder[0]).toBeLessThan(
      mockGetRequestEventScope.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it("asks for an event when two events share the year, and reads no broadcasts", async () => {
    const scope = { kind: "event_required", year: 2030, candidates: [{ id: "a" }, { id: "b" }] };
    mockGetRequestEventScope.mockResolvedValue(scope);

    const tree = await EmailHistoryPage();

    expect(propsOf(tree, mockScopeUnavailable)).toMatchObject({ scope, action: "/admin/email/history" });
    expect(mockSelect).not.toHaveBeenCalled();
  });

  it("lists event A's broadcasts and the year's camp-wide ones, never another event's", async () => {
    mockGetRequestEventScope.mockResolvedValue({ kind: "event", event: { id: "event-a" }, year: 2030 });
    selectBroadcasts([[]]);

    await EmailHistoryPage();

    const { sql, params } = dialect.sqlToQuery(where[0] as SQL);
    expect(sql).toMatch(
      /"event_id" = \$\d+ or \("email_broadcasts"\."event_id" is null and "email_broadcasts"\."year" = \$\d+\)/,
    );
    expect(params).toEqual(expect.arrayContaining(["org-1", "event-a", 2030]));
  });

  it("keeps the year's broadcasts for an org with no events", async () => {
    mockGetRequestEventScope.mockResolvedValue({ kind: "annual", year: 2030 });
    selectBroadcasts([[]]);

    await EmailHistoryPage();

    const { sql, params } = dialect.sqlToQuery(where[0] as SQL);
    expect(sql).not.toMatch(/event_id/);
    expect(params).toEqual(expect.arrayContaining(["org-1", 2030]));
  });

  it("shows pending preparation on mobile without counting its audience as sent", async () => {
    mockGetRequestEventScope.mockResolvedValue({ kind: "annual", year: 2030 });
    const selections = [
      [{ id: "job", senderName: "Organizer", preparationStatus: "uncertain" }],
      [{ id: "job", subject: "Update", recipientCount: 42, sentAt: null }],
    ];
    mockSelect.mockImplementation(() => {
      const chain = { from: () => chain, leftJoin: () => chain, where: async () => selections.shift() ?? [] };
      return chain;
    });
    const view = render(await EmailHistoryPage());
    expect(screen.getByText("Total Sent").parentElement).toHaveTextContent("0");
    expect(screen.getAllByText("Needs confirmation")).toHaveLength(2);
    expect(screen.getAllByText("Needs confirmation")[0]).toHaveClass("lg:hidden");
    view.unmount();
  });
});
