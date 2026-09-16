import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/db", () => ({
  dbAdmin: { query: { profiles: { findFirst: vi.fn() } } },
  profiles: {},
}));

vi.mock("drizzle-orm", () => ({ and: vi.fn(), eq: vi.fn() }));

import { dbAdmin } from "@playa-os/db";

import { getProfileRole, InactiveProfileError } from "./profiles";

const findFirst = vi.mocked(dbAdmin.query.profiles.findFirst);

describe("getProfileRole", () => {
  beforeEach(() => {
    findFirst.mockReset();
  });

  it("returns the profile role when active", async () => {
    findFirst.mockResolvedValue({ role: "admin", status: "active" } as never);
    await expect(getProfileRole("p1", "o1")).resolves.toBe("admin");
  });

  it("throws InactiveProfileError when the profile is inactive", async () => {
    findFirst.mockResolvedValue({ role: "member", status: "inactive" } as never);
    await expect(getProfileRole("p1", "o1")).rejects.toBeInstanceOf(InactiveProfileError);
  });

  it("defaults to member when the profile is missing", async () => {
    findFirst.mockResolvedValue(undefined);
    await expect(getProfileRole("p1", "o1")).resolves.toBe("member");
  });
});
