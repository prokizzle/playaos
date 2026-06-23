import { describe, expect, it } from "vitest";

import { buildDeliveryQuery, parseDateBoundaries } from "./delivery-filters-helpers";

describe("parseDateBoundaries", () => {
  it("returns inclusive ISO-UTC day boundaries", () => {
    expect(parseDateBoundaries("2026-06-01", "2026-06-23")).toEqual({
      fromIso: "2026-06-01T00:00:00.000Z",
      toIso: "2026-06-23T23:59:59.999Z",
    });
  });

  it("ignores missing or malformed dates", () => {
    expect(parseDateBoundaries(undefined, undefined)).toEqual({ fromIso: undefined, toIso: undefined });
    expect(parseDateBoundaries("nope", "6/23/2026")).toEqual({ fromIso: undefined, toIso: undefined });
  });

  it("ignores impossible calendar dates instead of producing an invalid SQL bound", () => {
    expect(parseDateBoundaries("2026-02-31", "2026-13-01")).toEqual({ fromIso: undefined, toIso: undefined });
  });
});

describe("buildDeliveryQuery", () => {
  it("keeps status + non-empty filters and omits page", () => {
    expect(buildDeliveryQuery({ status: "failed", from: "2026-06-01", to: "2026-06-23", q: "a@b.com" })).toBe(
      "status=failed&from=2026-06-01&to=2026-06-23&q=a%40b.com",
    );
  });

  it("drops empty/whitespace values", () => {
    expect(buildDeliveryQuery({ status: "pending", from: "", q: "   " })).toBe("status=pending");
    expect(buildDeliveryQuery({})).toBe("");
  });
});
