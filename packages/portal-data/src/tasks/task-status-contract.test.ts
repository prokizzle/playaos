import { beforeEach, describe, expect, it, vi } from "vitest";

import { ContractError } from "../contracts";
import type { TaskStatus } from "../contracts/tasks";

const { mockQueryFindFirst, mockQueryFindMany } = vi.hoisted(() => ({
  mockQueryFindFirst: vi.fn(),
  mockQueryFindMany: vi.fn().mockResolvedValue([]),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      tasks: {
        findFirst: mockQueryFindFirst,
        findMany: mockQueryFindMany,
      },
    },
  },
}));

vi.mock("@playa-os/db/schema", () => ({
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
      status: "open",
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
      status: "open",
      isSafetyCritical: false,
      assigneeId: "user-1",
      dependencies: null,
    });

    const ctx = await loadTaskStatusGuardContext("task-1");
    expect(ctx.task.id).toBe("task-1");
    expect(ctx.task.status).toBe("open");
    expect(ctx.dependencies).toEqual([]);
  });

  it("returns context with empty dependencies when deps array is empty", async () => {
    mockQueryFindFirst.mockResolvedValue({
      id: "task-2",
      title: "Test",
      status: "open",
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
      status: "open",
      isSafetyCritical: true,
      assigneeId: "user-1",
      dependencies: ["dep-1", "dep-2"],
    });
    mockQueryFindMany.mockResolvedValue([
      { id: "dep-1", status: "completed", title: "Dep 1" },
      { id: "dep-2", status: "open", title: "Dep 2" },
    ]);

    const ctx = await loadTaskStatusGuardContext("task-3");
    expect(ctx.dependencies).toHaveLength(2);
    expect(ctx.dependencies[0]).toEqual({ id: "dep-1", status: "completed", title: "Dep 1" });
  });

  it("adds placeholder entries for missing dependencies", async () => {
    mockQueryFindFirst.mockResolvedValue({
      id: "task-4",
      title: "Has Missing Dep",
      status: "open",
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
    it("allows open -> completed", () => {
      const ctx = makeContext({ status: "open" });
      expect(() => assertTaskStatusTransitionContract(ctx, "completed")).not.toThrow();
    });

    it("allows open -> cancelled", () => {
      const ctx = makeContext({ status: "open" });
      expect(() => assertTaskStatusTransitionContract(ctx, "cancelled")).not.toThrow();
    });

    it("allows completed -> open (reopen)", () => {
      const ctx = makeContext({ status: "completed" });
      expect(() => assertTaskStatusTransitionContract(ctx, "open")).not.toThrow();
    });

    it("allows same-state (no-op)", () => {
      const ctx = makeContext({ status: "open" });
      expect(() => assertTaskStatusTransitionContract(ctx, "open")).not.toThrow();
    });
  });

  describe("invalid transitions", () => {
    it("rejects cancelled -> open", () => {
      const ctx = makeContext({ status: "cancelled" });
      expect(() => assertTaskStatusTransitionContract(ctx, "open")).toThrow(ContractError);
    });

    it("rejects cancelled -> completed", () => {
      const ctx = makeContext({ status: "cancelled" });
      expect(() => assertTaskStatusTransitionContract(ctx, "completed")).toThrow(ContractError);
    });

    it("rejects completed -> cancelled", () => {
      const ctx = makeContext({ status: "completed" });
      expect(() => assertTaskStatusTransitionContract(ctx, "cancelled")).toThrow(ContractError);
    });

    it("rejects invalid status string", () => {
      const ctx = makeContext({ status: "open" });
      expect(() => assertTaskStatusTransitionContract(ctx, "pending")).toThrow(ContractError);
    });
  });

  describe("safety-critical tasks", () => {
    it("blocks completing safety-critical task with incomplete deps", () => {
      const ctx = makeContext({ status: "open", is_safety_critical: true, dependencies: ["dep-1"] }, [
        { id: "dep-1", status: "open", title: "Safety Dep" },
      ]);
      expect(() => assertTaskStatusTransitionContract(ctx, "completed")).toThrow(ContractError);
    });

    it("allows completing safety-critical task with all deps complete", () => {
      const ctx = makeContext({ status: "open", is_safety_critical: true, dependencies: ["dep-1"] }, [
        { id: "dep-1", status: "completed", title: "Safety Dep" },
      ]);
      expect(() => assertTaskStatusTransitionContract(ctx, "completed")).not.toThrow();
    });

    it("allows completing a non-safety-critical task regardless of dependency state", () => {
      const ctx = makeContext({ status: "open", is_safety_critical: false, dependencies: ["dep-1"] }, [
        { id: "dep-1", status: "open", title: "Dep" },
      ]);
      expect(() => assertTaskStatusTransitionContract(ctx, "completed")).not.toThrow();
    });
  });

  describe("custom options", () => {
    it("uses custom allowedStatusSlugs for validation", () => {
      const ctx = makeContext({ status: "open" });
      // "custom_status" is not in allowedStatusSlugs
      expect(() =>
        assertTaskStatusTransitionContract(ctx, "custom_status", {
          allowedStatusSlugs: ["open", "completed"],
        }),
      ).toThrow(ContractError);
    });

    it("uses custom cancelledSlug option", () => {
      // Verify the function accepts the cancelledSlug option without error
      const ctx = makeContext({ status: "open" });
      expect(() =>
        assertTaskStatusTransitionContract(ctx, "completed", {
          cancelledSlug: "archived",
        }),
      ).not.toThrow();
    });

    it("allows a transition from a custom source slug without a TypeError (PLA-1151)", () => {
      const ctx = makeContext({ status: "in_progress" as TaskStatus });
      expect(() =>
        assertTaskStatusTransitionContract(ctx, "completed", {
          allowedStatusSlugs: ["open", "in_progress", "completed", "cancelled"],
          terminalSlugs: ["completed", "cancelled"],
        }),
      ).not.toThrow();
    });

    it("refuses to leave a custom terminal source slug", () => {
      const ctx = makeContext({ status: "archived" as TaskStatus });
      expect(() =>
        assertTaskStatusTransitionContract(ctx, "open", {
          allowedStatusSlugs: ["open", "archived"],
          terminalSlugs: ["archived"],
        }),
      ).toThrow(ContractError);
    });

    it("still validates the destination for a custom source slug", () => {
      const ctx = makeContext({ status: "in_progress" as TaskStatus });
      expect(() =>
        assertTaskStatusTransitionContract(ctx, "not_a_status", {
          allowedStatusSlugs: ["open", "in_progress", "completed"],
        }),
      ).toThrow(ContractError);
    });
  });

  describe("is_safety_critical nullability", () => {
    it("treats null is_safety_critical as false", () => {
      const ctx = makeContext({ status: "open", is_safety_critical: null }, []);
      expect(() => assertTaskStatusTransitionContract(ctx, "completed")).not.toThrow();
    });
  });

  describe("completion rules", () => {
    it("allows completing an open task", () => {
      const ctx = makeContext({ status: "open" });
      expect(() => assertTaskStatusTransitionContract(ctx, "completed")).not.toThrow();
    });

    it("blocks completing a cancelled task (invalid transition)", () => {
      const ctx = makeContext({ status: "cancelled" });
      expect(() => assertTaskStatusTransitionContract(ctx, "completed")).toThrow(ContractError);
    });
  });
});
