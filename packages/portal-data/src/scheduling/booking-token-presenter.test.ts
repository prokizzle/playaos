import { describe, expect, it } from "vitest";

import { getBookingTokenUrl, toBookingToken } from "./booking-token-presenter";

describe("booking token presenter", () => {
  it("builds schedule URLs from tokens", () => {
    expect(getBookingTokenUrl("tok_123")).toBe("/schedule/tok_123");
  });

  it("maps database rows to booking token view objects", () => {
    expect(
      toBookingToken({
        id: "bt_1",
        applicationId: "app_1",
        token: "tok_123",
        expiresAt: null,
        createdAt: "2026-06-13T00:00:00.000Z",
      }),
    ).toEqual({
      id: "bt_1",
      applicationId: "app_1",
      token: "tok_123",
      url: "/schedule/tok_123",
      expiresAt: null,
      createdAt: "2026-06-13T00:00:00.000Z",
    });
  });
});
