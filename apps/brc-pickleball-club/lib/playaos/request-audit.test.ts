import { expect, it, vi } from "vitest";
vi.mock("next/headers", () => ({ headers: vi.fn() }));
import { projectRequestAudit } from "./request-audit";
it("accepts the deployment-trusted Vercel address and browser user agent", () => {
  expect(
    projectRequestAudit(
      new Headers({
        "x-vercel-forwarded-for": "203.0.113.4, 10.0.0.1",
        "x-forwarded-for": "192.0.2.9",
        "user-agent": "Browser",
      }),
      "1",
    ),
  ).toEqual({ ipAddress: "203.0.113.4", userAgent: "Browser" });
});
it.each(["", "0", "development"])("ignores forged forwarding headers off Vercel (%s)", (environment) => {
  expect(
    projectRequestAudit(
      new Headers({ "x-vercel-forwarded-for": "203.0.113.4", "x-forwarded-for": "192.0.2.9", "user-agent": "Browser" }),
      environment,
    ),
  ).toEqual({ userAgent: "Browser" });
});
it("never falls back to generic forwarded addresses and rejects malformed trusted values", () => {
  expect(
    projectRequestAudit(new Headers({ "x-vercel-forwarded-for": "forged", "x-forwarded-for": "192.0.2.9" }), "1"),
  ).toEqual({});
  expect(projectRequestAudit(new Headers({ "x-forwarded-for": "192.0.2.9" }), "1")).toEqual({});
});
