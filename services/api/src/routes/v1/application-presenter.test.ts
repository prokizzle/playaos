import { describe, expect, it } from "vitest";

import { presentApplication } from "./application-presenter";

describe("presentApplication", () => {
  it("derives profile email and name parts when profile data is joined", () => {
    expect(
      presentApplication({
        id: "app-1",
        userId: "user-1",
        orgId: "org-1",
        status: "pending",
        year: 2026,
        createdAt: null,
        updatedAt: null,
        email: "form@example.com",
        profile_userId: { id: "user-1", name: "Ada Lovelace", email: "profile@example.com", phone: null },
      }),
    ).toMatchObject({
      email: "profile@example.com",
      firstName: "Ada",
      lastName: "Lovelace",
    });
  });
});
