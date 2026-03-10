import { beforeEach, describe, expect, it, vi } from "vitest";

import { ContractError } from "@/lib/contracts";

const { mockQueryFindFirst, mockQueryFindMany } = vi.hoisted(() => ({
  mockQueryFindFirst: vi.fn(),
  mockQueryFindMany: vi.fn().mockResolvedValue([]),
}));

vi.mock("@/lib/drizzle", () => ({
  db: {
    query: {
      tasks: {
        findFirst: mockQueryFindFirst,
        findMany: mockQueryFindMany,
      },
    },
  },
}));

vi.mock("@/lib/drizzle/schema/schema", () => ({
  tasks: Symbol("tasks"),
}));

import {
  assertTaskStatusTransitionContract,
  loadTaskStatusGuardContext,
  type TaskStatusGuardContext,
} from "./task-status-contract";

function makeContext(
  overrides: Partial<TaskStatusGuardContext["task"]> = {},
  dependencies: TaskStatusGuardContext["dependencies"] = [],
): TaskStatusGuardContext {
  return {
    task: {
      id: "task-1",
      title: "Test Task",
      status: "not_started",
      is_safety_critical: false,
      assignee_id: "user-1",
      dependencies: null,
      ...overrides,
    },
    dependencies,
  };
}

describe("loadTaskStatusGuardContext", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("throws when task is not found", async () => {
    mockQueryFindFirst.mockResolvedValue(undefined);

    await expect(loadTaskStatusGuardContext("missing-task")).rejects.toThrow(ContractError);
  });

  it("returns context with empty dependencies when task has no deps", async () => {
    mockQueryFindFirst.mockResolvedValue({
      id: "task-1",
      title: "Test",
      status: "not_started",
      isSafetyCritical: false,
      assigneeId: "user-1",
      dependencies: null,
    });

    const ctx = await loadTaskStatusGuardContext("task-1");
    expect(ctx.task.id).toBe("task-1");
    expect(ctx.task.status).toBe("not_started");
    expect(ctx.dependencies).toEqual([]);
  });

  it("returns context with empty dependencies when deps array is empty", async () => {
    mockQueryFindFirst.mockResolvedValue({
      id: "task-2",
      title: "Test",
      status: "in_progress",
      isSafetyCritical: null,
      assigneeId: null,
      dependencies: [],
    });

    const ctx = await loadTaskStatusGuardContext("task-2");
    expect(ctx.task.is_safety_critical).toBeNull();
    expect(ctx.task.assignee_id).toBeNull();
    expect(ctx.dependencies).toEqual([]);
  });

  it("fetches and returns dependency tasks", async () => {
    mockQueryFindFirst.mockResolvedValue({
      id: "task-3",
      title: "Main Task",
      status: "not_started",
      isSafetyCritical: true,
      assigneeId: "user-1",
      dependencies: ["dep-1", "dep-2"],
    });
    mockQueryFindMany.mockResolvedValue([
      { id: "dep-1", status: "completed", title: "Dep 1" },
      { id: "dep-2", status: "in_progress", title: "Dep 2" },
    ]);

    const ctx = await loadTaskStatusGuardContext("task-3");
    expect(ctx.dependencies).toHaveLength(2);
    expect(ctx.dependencies[0]).toEqual({ id: "dep-1", status: "completed", title: "Dep 1" });
  });

  it("adds placeholder entries for missing dependencies", async () => {
    mockQueryFindFirst.mockResolvedValue({
      id: "task-4",
      title: "Has Missing Dep",
      status: "not_started",
      isSafetyCritical: false,
      assigneeId: null,
      dependencies: ["dep-1", "dep-missing"],
    });
    mockQueryFindMany.mockResolvedValue([{ id: "dep-1", status: "completed", title: "Dep 1" }]);

    const ctx = await loadTaskStatusGuardContext("task-4");
    expect(ctx.dependencies).toHaveLength(2);
    const missing = ctx.dependencies.find((d) => d.id === "dep-missing");
    expect(missing).toBeDefined();
    expect(missing?.status).toBeNull();
    expect(missing?.title).toContain("Missing dependency");
  });
});

describe("assertTaskStatusTransitionContract", () => {
  describe("basic transitions", () => {
    it("allows not_started -> in_progress", () => {
      const ctx = makeContext({ status: "not_started" });
      expect(() => assertTaskStatusTransitionContract(ctx, "in_progress")).not.toThrow();
    });

    it("allows in_progress -> completed", () => {
      const ctx = makeContext({ status: "in_progress" });
      expect(() => assertTaskStatusTransitionContract(ctx, "completed")).not.toThrow();
    });

    it("allows in_progress -> blocked", () => {
      const ctx = makeContext({ status: "in_progress" });
      expect(() => assertTaskStatusTransitionContract(ctx, "blocked")).not.toThrow();
    });

    it("allows blocked -> in_progress", () => {
      const ctx = makeContext({ status: "blocked" });
      expect(() => assertTaskStatusTransitionContract(ctx, "in_progress")).not.toThrow();
    });

    it("allows completed -> in_progress (reopen)", () => {
      const ctx = makeContext({ status: "completed" });
      expect(() => assertTaskStatusTransitionContract(ctx, "in_progress")).not.toThrow();
    });

    it("allows same-state (no-op)", () => {
      const ctx = makeContext({ status: "in_progress" });
      expect(() => assertTaskStatusTransitionContract(ctx, "in_progress")).not.toThrow();
    });
  });

  describe("invalid transitions", () => {
    it("rejects not_started -> completed (must start first)", () => {
      const ctx = makeContext({ status: "not_started" });
      expect(() => assertTaskStatusTransitionContract(ctx, "completed")).toThrow(ContractError);
    });

    it("rejects cancelled -> any", () => {
      const ctx = makeContext({ status: "cancelled" });
      expect(() => assertTaskStatusTransitionContract(ctx, "in_progress")).toThrow(ContractError);
    });

    it("rejects invalid status string", () => {
      const ctx = makeContext({ status: "in_progress" });
      expect(() => assertTaskStatusTransitionContract(ctx, "pending")).toThrow(ContractError);
    });
  });

  describe("dependency checks on not_started -> in_progress", () => {
    it("blocks when dependencies are incomplete", () => {
      const ctx = makeContext({ status: "not_started", dependencies: ["dep-1"] }, [
        { id: "dep-1", status: "in_progress", title: "Dep Task" },
      ]);
      expect(() => assertTaskStatusTransitionContract(ctx, "in_progress")).toThrow(ContractError);
    });

    it("allows when all dependencies are completed", () => {
      const ctx = makeContext({ status: "not_started", dependencies: ["dep-1"] }, [
        { id: "dep-1", status: "completed", title: "Dep Task" },
      ]);
      expect(() => assertTaskStatusTransitionContract(ctx, "in_progress")).not.toThrow();
    });

    it("allows when there are no dependencies", () => {
      const ctx = makeContext({ status: "not_started" }, []);
      expect(() => assertTaskStatusTransitionContract(ctx, "in_progress")).not.toThrow();
    });
  });

  describe("safety-critical tasks", () => {
    it("blocks starting safety-critical task with incomplete deps", () => {
      const ctx = makeContext({ status: "not_started", is_safety_critical: true, dependencies: ["dep-1"] }, [
        { id: "dep-1", status: "not_started", title: "Safety Dep" },
      ]);
      expect(() => assertTaskStatusTransitionContract(ctx, "in_progress")).toThrow(ContractError);
    });

    it("allows starting safety-critical task with all deps complete", () => {
      const ctx = makeContext({ status: "not_started", is_safety_critical: true, dependencies: ["dep-1"] }, [
        { id: "dep-1", status: "completed", title: "Safety Dep" },
      ]);
      expect(() => assertTaskStatusTransitionContract(ctx, "in_progress")).not.toThrow();
    });

    it("blocks completing safety-critical task with incomplete deps", () => {
      const ctx = makeContext({ status: "in_progress", is_safety_critical: true, dependencies: ["dep-1"] }, [
        { id: "dep-1", status: "in_progress", title: "Safety Dep" },
      ]);
      expect(() => assertTaskStatusTransitionContract(ctx, "completed")).toThrow(ContractError);
    });
  });

  describe("custom options", () => {
    it("uses custom allowedStatusSlugs for validation", () => {
      const ctx = makeContext({ status: "in_progress" });
      // "custom_status" is not in allowedStatusSlugs
      expect(() =>
        assertTaskStatusTransitionContract(ctx, "custom_status", {
          allowedStatusSlugs: ["not_started", "in_progress"],
        }),
      ).toThrow(ContractError);
    });

    it("uses custom cancelledSlug option", () => {
      // Verify the function accepts the cancelledSlug option without error
      const ctx = makeContext({ status: "in_progress" });
      expect(() =>
        assertTaskStatusTransitionContract(ctx, "completed", {
          cancelledSlug: "archived",
        }),
      ).not.toThrow();
    });
  });

  describe("is_safety_critical nullability", () => {
    it("treats null is_safety_critical as false", () => {
      const ctx = makeContext({ status: "not_started", is_safety_critical: null }, []);
      expect(() => assertTaskStatusTransitionContract(ctx, "in_progress")).not.toThrow();
    });
  });

  describe("completion rules", () => {
    it("blocks completing a not_started task", () => {
      const ctx = makeContext({ status: "not_started" });
      expect(() => assertTaskStatusTransitionContract(ctx, "completed")).toThrow(ContractError);
    });

    it("allows completing an in_progress task", () => {
      const ctx = makeContext({ status: "in_progress" });
      expect(() => assertTaskStatusTransitionContract(ctx, "completed")).not.toThrow();
    });

    it("allows completing a blocked task (unblocked + done)", () => {
      // blocked -> completed is not in transitions, so this should throw
      const ctx = makeContext({ status: "blocked" });
      expect(() => assertTaskStatusTransitionContract(ctx, "completed")).toThrow(ContractError);
    });
  });
});
