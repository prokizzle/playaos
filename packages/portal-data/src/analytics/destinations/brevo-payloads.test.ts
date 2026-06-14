import { describe, expect, it } from "vitest";

import { toBrevoAttributes, toBrevoEventProperties } from "./brevo-payloads";

describe("toBrevoAttributes", () => {
  it("maps supported traits to Brevo uppercase attributes", () => {
    expect(
      toBrevoAttributes({
        hasPaidBaseDues: true,
        shelterType: "rv",
        ignored: "value",
        bad: null,
      }),
    ).toEqual({
      HAS_PAID_BASE_DUES: true,
      SHELTER_TYPE: "rv",
    });
  });
});

describe("toBrevoEventProperties", () => {
  it("keeps Brevo-safe event property values", () => {
    const fn = () => undefined;
    expect(toBrevoEventProperties({ a: "x", b: 1, c: true, d: ["x"], e: { nested: true }, fn })).toEqual({
      a: "x",
      b: 1,
      c: true,
      d: ["x"],
      e: { nested: true },
    });
  });
});
