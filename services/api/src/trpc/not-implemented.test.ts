import { TRPCError } from "@trpc/server";
import { describe, expect, it } from "vitest";

import { notImplementedOnFrozenTrpc, skippedSideEffectOnFrozenTrpc } from "./not-implemented";

describe("notImplementedOnFrozenTrpc", () => {
  it("throws NOT_IMPLEMENTED naming the capability and ADR-054", () => {
    let thrown: unknown;
    try {
      notImplementedOnFrozenTrpc("Google Calendar listCalendars");
    } catch (err) {
      thrown = err;
    }

    expect(thrown).toBeInstanceOf(TRPCError);
    expect(thrown).toMatchObject({
      code: "NOT_IMPLEMENTED",
      message: expect.stringMatching(/Google Calendar listCalendars.*ADR-054/),
    });
  });
});

describe("skippedSideEffectOnFrozenTrpc", () => {
  it("is a no-op so mutations can complete without silent TODO comments", () => {
    expect(() => skippedSideEffectOnFrozenTrpc("shift-assignment-push")).not.toThrow();
  });
});
