import { describe, expect, it } from "vitest";

import { keys } from "./query-keys";

describe("query-keys", () => {
  it("exports stable root key", () => {
    expect(keys.all).toEqual(["@playaos"]);
  });

  it("members keys include params in list/get", () => {
    expect(keys.members.all()).toEqual(["@playaos", "members"]);
    expect(keys.members.list()).toEqual(["@playaos", "members", "list", undefined]);
    expect(keys.members.list({ role: "admin", status: "active" })).toEqual([
      "@playaos",
      "members",
      "list",
      { role: "admin", status: "active" },
    ]);
    expect(keys.members.get("id-1")).toEqual(["@playaos", "members", "get", "id-1"]);
  });

  it("applications list carries filters", () => {
    expect(keys.applications.all()).toEqual(["@playaos", "applications"]);
    expect(keys.applications.list()).toEqual(["@playaos", "applications", "list", undefined]);
    expect(keys.applications.list({ status: "pending", year: 2026 })).toEqual([
      "@playaos",
      "applications",
      "list",
      { status: "pending", year: 2026 },
    ]);
  });

  it("dues and shifts list helpers", () => {
    expect(keys.dues.all()).toEqual(["@playaos", "dues"]);
    expect(keys.dues.list()).toEqual(["@playaos", "dues", "list", undefined]);
    expect(keys.shifts.all()).toEqual(["@playaos", "shifts"]);
    expect(keys.shifts.list()).toEqual(["@playaos", "shifts", "list", undefined]);
    expect(keys.dues.list({ userId: "u1", year: 2026 })).toEqual([
      "@playaos",
      "dues",
      "list",
      { userId: "u1", year: 2026 },
    ]);
    expect(keys.shifts.list({ year: 2026, publishedOnly: true })).toEqual([
      "@playaos",
      "shifts",
      "list",
      { year: 2026, publishedOnly: true },
    ]);
  });

  it("org keys", () => {
    expect(keys.org.all()).toEqual(["@playaos", "org"]);
    expect(keys.org.get()).toEqual(["@playaos", "org", "get"]);
  });
});
