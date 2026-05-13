import { describe, expect, it } from "vitest";

import { pgmqDlqName, pgmqName, QUEUE_NAMES } from "./types";

describe("queue naming", () => {
  it("prefixes each queue name for pgmq", () => {
    for (const q of QUEUE_NAMES) {
      expect(pgmqName(q)).toBe(`playaos_${q}_queue`);
      expect(pgmqDlqName(q)).toBe(`playaos_${q}_dlq`);
    }
  });
});
