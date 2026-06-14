import { describe, expect, it } from "vitest";

import { presentReferral } from "./referral-presenter";

describe("presentReferral", () => {
  it("maps referral rows to API response fields", () => {
    expect(
      presentReferral({
        id: "11111111-1111-4111-8111-111111111111",
        referrerId: "22222222-2222-4222-8222-222222222222",
        referredEmail: "new@example.com",
        referredName: null,
        status: "pending",
        createdAt: "2026-06-13T00:00:00.000Z",
        orgId: "33333333-3333-4333-8333-333333333333",
      }),
    ).toEqual({
      id: "11111111-1111-4111-8111-111111111111",
      referrerId: "22222222-2222-4222-8222-222222222222",
      referredEmail: "new@example.com",
      referredName: null,
      status: "pending",
      createdAt: "2026-06-13T00:00:00.000Z",
      orgId: "33333333-3333-4333-8333-333333333333",
    });
  });
});
