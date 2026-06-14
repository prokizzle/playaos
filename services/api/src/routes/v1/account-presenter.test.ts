import { describe, expect, it } from "vitest";

import { presentAccount } from "./account-presenter";

describe("presentAccount", () => {
  it("normalizes admin roles while preserving account fields", () => {
    expect(
      presentAccount({
        id: "00000000-0000-4000-8000-000000000001",
        email: "ada@example.com",
        name: "Ada",
        firstName: "Ada",
        lastName: "Lovelace",
        role: "member",
        adminRoles: ["admin"],
        isDeveloper: false,
        status: "active",
        invitedAt: null,
        createdAt: "2026-06-13T00:00:00.000Z",
      }),
    ).toMatchObject({ email: "ada@example.com", adminRoles: [] });
  });
});
