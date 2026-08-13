import type { ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockGetTaskPhases } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockGetTaskPhases: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mockRequireAdminContext,
}));

vi.mock("@playa-os/portal-data/tasks/categories", () => ({
  getTaskPhases: mockGetTaskPhases,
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

describe("admin tasks page gates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", userId: "user-1" });
    mockGetTaskPhases.mockResolvedValue([]);
  });

  it("gates entry with requireAdminContext", async () => {
    await AdminTasksPage({ searchParams: Promise.resolve({}) });
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
  });

  it("calls requireAdminContext before category lookups", async () => {
    await AdminTasksPage({ searchParams: Promise.resolve({}) });
    const ctxOrder = mockRequireAdminContext.mock.invocationCallOrder[0];
    const phasesOrder = mockGetTaskPhases.mock.invocationCallOrder[0];
    expect(ctxOrder).toBeLessThan(phasesOrder);
  });
});
