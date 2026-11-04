import { describe, expect, it } from "vitest";
import { QUEUE_CLASSIFICATION, suppressInDemo } from "./demo-suppression";
import { QUEUE_MAP } from "./queues";

describe("demo outbound suppression", () => {
  it("classifies every queue the worker serves", () => {
    expect(Object.keys(QUEUE_CLASSIFICATION).sort()).toEqual(Object.keys(QUEUE_MAP).sort());
  });

  it.each(["email", "push", "outbound_webhook", "givebutter_discount_cleanup"])(
    "suppresses external queue %s in demo mode",
    (queue) => {
      expect(suppressInDemo(queue, "1")).toBe(true);
      expect(suppressInDemo(queue, undefined)).toBe(false);
      expect(suppressInDemo(queue, "0")).toBe(false);
    },
  );

  it.each(Object.entries(QUEUE_CLASSIFICATION).filter(([, kind]) => kind === "internal").map(([queue]) => queue))(
    "runs internal queue %s in demo mode",
    (queue) => {
      expect(suppressInDemo(queue, "1")).toBe(false);
    },
  );

  it("fails closed for an unclassified queue", () => {
    expect(suppressInDemo("future_provider_queue", "1")).toBe(true);
  });
});
