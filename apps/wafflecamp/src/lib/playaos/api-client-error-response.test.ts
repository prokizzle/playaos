import { ApiClientError } from "@playaos/api-client";
import { describe, expect, it } from "vitest";

import { apiClientErrorResponse } from "./api-client-error-response";

describe("apiClientErrorResponse (playa-0i3qp.11.83)", () => {
  it("passes a 409 EVENT_REQUIRED on with its status, code and candidates", async () => {
    const details = { candidates: [{ id: "event-2041", name: "Burn 2041", startDate: "2041-08-30", endDate: null }] };
    const response = apiClientErrorResponse(
      new ApiClientError(409, "EVENT_REQUIRED", "Pick an event", undefined, details),
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "Pick an event", code: "EVENT_REQUIRED", details });
  });

  it("sends no details key when the API body had none", async () => {
    const response = apiClientErrorResponse(new ApiClientError(409, "EVENT_REQUIRED", "Pick an event"));
    expect(await response.json()).toEqual({ error: "Pick an event", code: "EVENT_REQUIRED" });
  });

  it("never sends the error's cause or stack", async () => {
    const error = new ApiClientError(502, "UPSTREAM", "Bad gateway");
    Object.assign(error, { cause: new Error("https://internal.test/v1 refused") });
    const body = await apiClientErrorResponse(error).text();
    expect(body).not.toContain("internal.test");
    expect(body).not.toContain("at ");
    expect(JSON.parse(body)).toEqual({ error: "Bad gateway", code: "UPSTREAM" });
  });

  it("answers a stale-event 404 with the canonical message, whatever id PlayaOS appended", async () => {
    const stale = apiClientErrorResponse(
      new ApiClientError(404, "NOT_FOUND", "Event not found: 11111111-1111-4111-8111-111111111111"),
    );
    expect(stale.status).toBe(404);
    expect(await stale.json()).toEqual({ error: "Event not found", code: "NOT_FOUND" });
    const other = apiClientErrorResponse(new ApiClientError(404, "NOT_FOUND", "Event not found in this organization"));
    expect(await other.json()).toEqual({ error: "Event not found in this organization", code: "NOT_FOUND" });
  });

  it("passes the API's Retry-After on with a 429", () => {
    const response = apiClientErrorResponse(new ApiClientError(429, "RATE_LIMIT", "Too Many Requests", 23));
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("23");
  });

  it("sends no Retry-After on a 429 without one, or on other statuses", () => {
    expect(
      apiClientErrorResponse(new ApiClientError(429, "RATE_LIMIT", "Too Many Requests")).headers.get("Retry-After"),
    ).toBeNull();
    expect(
      apiClientErrorResponse(new ApiClientError(503, "UNAVAILABLE", "Unavailable", 5)).headers.get("Retry-After"),
    ).toBeNull();
  });
});
