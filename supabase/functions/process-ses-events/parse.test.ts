import { describe, expect, it } from "vitest";
import { parseSqsBody } from "./parse";

const sesEvent = { eventType: "Delivery", mail: { messageId: "m-1" }, delivery: { timestamp: "2026-07-02T00:00:00Z" } };

describe("parseSqsBody", () => {
  it("parses a raw SES event body", () => {
    expect(parseSqsBody(JSON.stringify(sesEvent))?.mail.messageId).toBe("m-1");
  });
  it("unwraps an SNS envelope", () => {
    const env = JSON.stringify({ Type: "Notification", Message: JSON.stringify(sesEvent) });
    expect(parseSqsBody(env)?.eventType).toBe("Delivery");
  });
  it("returns null on non-JSON", () => {
    expect(parseSqsBody("not json")).toBeNull();
  });
  it("returns null when required fields are missing", () => {
    expect(parseSqsBody(JSON.stringify({ eventType: "Delivery" }))).toBeNull();
    expect(parseSqsBody(JSON.stringify({ mail: { messageId: "x" } }))).toBeNull();
  });
});
