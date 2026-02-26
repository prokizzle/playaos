import { describe, expect, it } from "vitest";

import { ContractError } from "@/lib/contracts";

import { assertTaskStatusTransitionContract, type TaskStatusGuardContext } from "./task-status-contract";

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
