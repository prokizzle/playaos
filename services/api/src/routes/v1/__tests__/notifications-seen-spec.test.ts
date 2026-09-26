import { describe, expect, it } from "vitest";

/**
 * The checked-in OpenAPI spec (apps/docs/openapi.json) must agree with the live route
 * definitions: PUT /notifications/seen cannot produce a 404 — the member profile is
 * resolved by auth middleware before the handler runs, and the handler always returns
 * the persisted high-water mark with 200.
 */
import specJson from "../../../../../../apps/docs/openapi.json";

const spec = specJson as {
  paths: Record<string, Record<string, { responses: Record<string, unknown> }>>;
};

describe("PUT /notifications/seen spec agreement", () => {
  it("advertises exactly the responses the handler can produce", () => {
    const responses = spec.paths["/notifications/seen"]?.put?.responses;
    expect(responses).toBeDefined();
    expect(Object.keys(responses ?? {})).toEqual(["200", "401", "403", "429"]);
  });
});
