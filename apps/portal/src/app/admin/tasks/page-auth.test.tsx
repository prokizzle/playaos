import type { ReactNode } from "react";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockGetTaskPhases: vi.fn(),
  mockGetScope: vi.fn(),
  mockActiveParticipants: vi.fn(),
  mockFeatureInScope: vi.fn(),
  /** Right-hand values passed to every `eq(...)` during a page render. */
  eqRights: [] as unknown[],
}));

// The capability guard has its own tests (lib/event-features.test.ts); keep it inert here.
vi.mock("@/lib/event-features", () => ({ requireEventFeatureInScope: h.mockFeatureInScope }));
vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: h.mockRequireAdminContext,
}));

vi.mock("@/lib/request-event-scope", () => ({
  getRequestEventScope: h.mockGetScope,
  eventScopeToken: (scope: { kind: string; year: number; event?: { id: string } }) =>
    scope.kind === "event" ? scope.event?.id : `annual:${scope.year}`,
}));
vi.mock("@/lib/active-event-participants", () => ({ listActiveEventParticipantIds: h.mockActiveParticipants }));
vi.mock("@/components/admin-scope-unavailable", () => ({ AdminScopeUnavailable: () => null }));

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
vi.mock("./task-form", () => ({
  TaskForm: function TaskForm() {
    return null;
  },
}));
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
const { createTask } = await import("./actions");
const { AdminScopeUnavailable } = await import("@/components/admin-scope-unavailable");
const { TaskForm } = await import("./task-form");

/** Props of the first element of `type` in a rendered tree. */
function findProps(node: unknown, type: unknown): Record<string, unknown> | undefined {
  if (node == null || typeof node !== "object") return undefined;
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findProps(child, type);
      if (found) return found;
    }
    return undefined;
  }
  const el = node as { type?: unknown; props?: Record<string, unknown> };
  if (el.type === type) return el.props;
  return findProps(el.props?.children, type);
}

const EVENT_A = { kind: "event", event: { id: "event-a", name: "Event A" }, year: 2026 };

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
    h.mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", userId: "user-1", profileId: "p-1", role: "admin" });
    h.mockGetScope.mockResolvedValue({ kind: "annual", year: 2026 });
    h.mockActiveParticipants.mockResolvedValue(new Set());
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

  it.each([
    { kind: "year_required", reason: "no_active_year" },
    { kind: "event_required", year: 2026, candidates: [{ id: "event-a" }, { id: "event-b" }] },
  ])("shows the scope notice instead of tasks for $kind", async (scope) => {
    h.mockGetScope.mockResolvedValue(scope);

    const tree = await AdminTasksPage({ searchParams: Promise.resolve({}) });

    expect(h.mockGetTaskPhases).not.toHaveBeenCalled();
    expect(findProps(tree, AdminScopeUnavailable)).toMatchObject({ scope, action: "/admin/tasks" });
  });

  it("resolves the scope for the admin actor as a manage operation", async () => {
    await AdminTasksPage({ searchParams: Promise.resolve({}) });

    expect(h.mockGetScope).toHaveBeenCalledWith({ orgId: "org-1", profileId: "p-1", role: "admin" }, "manage");
  });

  it("scopes a delegated admin admitted by requireAdminContext as an organizer", async () => {
    h.mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", userId: "user-1", profileId: "p-1", role: "member" });

    await AdminTasksPage({ searchParams: Promise.resolve({}) });

    expect(h.mockGetScope).toHaveBeenCalledWith({ orgId: "org-1", profileId: "p-1", role: "admin" }, "manage");
  });

  it("denies a plain member at the gate, before resolving any scope", async () => {
    h.mockRequireAdminContext.mockRejectedValue(new Error("Forbidden"));

    await expect(AdminTasksPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("Forbidden");
    expect(h.mockGetScope).not.toHaveBeenCalled();
  });

  it("binds annual list and status queries to the configured year, not the server clock", async () => {
    await AdminTasksPage({ searchParams: Promise.resolve({}) });

    expect(h.eqRights).toContain(2026);
    expect(h.eqRights).not.toContain(2030);
  });

  it("checks the tasks capability for the resolved event, not only an explicit selection", async () => {
    h.mockGetScope.mockResolvedValue(EVENT_A);

    await AdminTasksPage({ searchParams: Promise.resolve({}) });

    expect(h.mockFeatureInScope).toHaveBeenCalledWith("TasksManagement", "org-1", "event-a");
  });

  it("checks the tasks capability against the organization on the annual path", async () => {
    await AdminTasksPage({ searchParams: Promise.resolve({}) });

    expect(h.mockFeatureInScope).toHaveBeenCalledWith("TasksManagement", "org-1", null);
  });

  it("reads only the selected event's tasks, not other same-year events' rows", async () => {
    h.mockGetScope.mockResolvedValue(EVENT_A);

    const tree = await AdminTasksPage({ searchParams: Promise.resolve({}) });

    expect(h.eqRights).toContain("event-a");
    // A year filter would also match event B's 2026 tasks.
    expect(h.eqRights).not.toContain(2026);
    expect(collectText(tree)).toContain("Event A");
  });

  it("binds the create form to the rendered event", async () => {
    h.mockGetScope.mockResolvedValue(EVENT_A);
    const tree = await AdminTasksPage({ searchParams: Promise.resolve({}) });
    const props = findProps(tree, TaskForm) as { createAction: (fd: FormData) => unknown };

    const fd = new FormData();
    await props.createAction(fd);

    expect(createTask).toHaveBeenCalledWith("event-a", fd);
  });
});
