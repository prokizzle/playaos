import { describe, expect, it } from "vitest";

import { identifyFromDb, identifyFromDbAsync } from "./identify-from-db";

describe("identifyFromDb", () => {
  it("is a no-op while no analytics destination is configured", () => {
    expect(identifyFromDb("user-1")).toBeUndefined();
  });
});

describe("identifyFromDbAsync", () => {
  it("resolves without querying while no analytics destination is configured", async () => {
    await expect(identifyFromDbAsync("user-1")).resolves.toBeUndefined();
  });
});
