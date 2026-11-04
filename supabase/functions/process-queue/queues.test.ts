import { describe, expect, it } from "vitest";
import { isQueueName, QUEUE_MAP } from "./queues";

describe("isQueueName", () => {
  it("accepts every served queue", () => {
    for (const name of Object.keys(QUEUE_MAP)) expect(isQueueName(name)).toBe(true);
  });

  it.each(["toString", "__proto__", "constructor", "hasOwnProperty", "", "unknown-queue"])(
    "rejects %j, including inherited Object.prototype names",
    (name) => {
      expect(isQueueName(name)).toBe(false);
    },
  );

  it.each([undefined, null, 1, {}])("rejects non-string %j", (value) => {
    expect(isQueueName(value)).toBe(false);
  });
});
