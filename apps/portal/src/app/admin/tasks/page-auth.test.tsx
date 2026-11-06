import type { ReactNode } from "react";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockGetTaskPhases: vi.fn(),
  mockGetActiveYear: vi.fn(),
  /** Right-hand values passed to every `eq(...)` during a page render. */
  eqRights: [] as unknown[],
}));

// The capability guard has its own tests (lib/event-features.test.ts); keep it inert here.
vi.mock("@/lib/event-features", () => ({ requireEventFeature: vi.fn() }));
vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: h.mockRequireAdminContext,
}));

vi.mock("@playa-os/portal-data/queries/active-year", () => ({
  getActiveYear: h.mockGetActiveYear,
}));

vi.mock("@playa-os/portal-data/tasks/categories", () => ({
  getTaskPhases: h.mockGetTaskPhases,
  getTaskPriorities: vi.fn().mockResolvedValue([]),
  getTaskStatuses: vi.fn().mockResolvedValue([]),
  getTaskTeams: vi.fn().mockResolvedValue([]),
  toBadgeColorMap: vi.fn(() => ({})),
  toLabelMap: vi.fn(() => ({})),
}));

vi.mock("./actions", () => ({
  createTask: vi.fn(),
  deleteTask: vi.fn(),
  toggleTaskComplete: vi.fn(),
  updateTask: vi.fn(),
  updateTaskAssignee: vi.fn(),
  updateTaskStatus: vi.fn(),
}));

vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children }: { children?: ReactNode }) => children ?? null,
  Card: ({ children }: { children?: ReactNode }) => children ?? null,
  PageHeader: () => null,
  StatCard: () => null,
}));

vi.mock("./my-tasks", () => ({ MyTasks: () => null }));
vi.mock("./task-form", () => ({ TaskForm: () => null }));
vi.mock("./task-schedule-grid", () => ({ TaskScheduleGrid: () => null }));
vi.mock("./task-table", () => ({ TaskTable: () => null }));

vi.mock("drizzle-orm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm")>();
  return {
    ...actual,
    eq: (left: unknown, right: unknown) => {
      h.eqRights.push(right);
      return actual.eq(left as never, right as never);
    },
  };
});

// A query-builder stub that resolves to `[]` whether awaited directly (no
// `.orderBy()` call, e.g. the blocked-badge status lookup) or chained with
// `.orderBy()` (e.g. the main task list query).
function queryResult() {
  const result = Promise.resolve([]) as Promise<never[]> & { orderBy: () => Promise<never[]> };
  result.orderBy = vi.fn().mockResolvedValue([]);
  return result;
}

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        leftJoin: vi.fn(() => ({
          where: vi.fn(() => queryResult()),
        })),
        where: vi.fn(() => queryResult()),
      })),
    })),
  },
}));

const { default: AdminTasksPage } = await import("./page");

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

describe("admin tasks page gates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.eqRights.length = 0;
    // Server clock ≠ camp year — any regression to getFullYear() would bind 2030.
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2030-01-15T12:00:00Z"));
    h.mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", userId: "user-1" });
    h.mockGetActiveYear.mockResolvedValue({ year: 2026 });
    h.mockGetTaskPhases.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("gates entry with requireAdminContext", async () => {
    await AdminTasksPage({ searchParams: Promise.resolve({}) });
    expect(h.mockRequireAdminContext).toHaveBeenCalledTimes(1);
  });

  it("calls requireAdminContext before category lookups", async () => {
    await AdminTasksPage({ searchParams: Promise.resolve({}) });
    const ctxOrder = h.mockRequireAdminContext.mock.invocationCallOrder[0];
    const phasesOrder = h.mockGetTaskPhases.mock.invocationCallOrder[0];
    expect(ctxOrder).toBeLessThan(phasesOrder);
  });

  it("renders an empty state when there is no active camp year", async () => {
    h.mockGetActiveYear.mockResolvedValue(null);

    const tree = await AdminTasksPage({ searchParams: Promise.resolve({}) });

    expect(h.mockGetTaskPhases).not.toHaveBeenCalled();
    expect(collectText(tree)).toContain("No active camp year");
  });

  it("binds list and status queries to the active camp year, not the server clock", async () => {
    await AdminTasksPage({ searchParams: Promise.resolve({}) });

    expect(h.eqRights).toContain(2026);
    expect(h.eqRights).not.toContain(2030);
  });
});
