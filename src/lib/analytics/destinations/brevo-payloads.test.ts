import { describe, expect, it } from "vitest";

import { toBrevoAttributes, toBrevoEventProperties } from "./brevo-payloads";

describe("root Brevo payload mapping", () => {
  it("maps supported traits to Brevo attributes", () => {
    expect(toBrevoAttributes({ role: "admin", hasLoggedIn: true, ignored: null })).toEqual({
      ROLE: "admin",
      HAS_LOGGED_IN: true,
    });
  });

  it("filters event properties to Brevo-safe values", () => {
    expect(toBrevoEventProperties({ ok: true, count: 1, nested: { a: 1 }, fn: () => undefined })).toEqual({
      ok: true,
      count: 1,
      nested: { a: 1 },
    });
  });
});
