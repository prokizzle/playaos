import { describe, expect, it, vi } from "vitest";

describe("packages/db lazy db client", () => {
  it("throws when DATABASE_URL is missing on first access", async () => {
    const had = process.env.DATABASE_URL;
    try {
      delete process.env.DATABASE_URL;
      vi.resetModules();
      const { db } = await import("./client");
      expect(() => db.query).toThrow("DATABASE_URL must be set");
    } finally {
      if (had === undefined) {
        delete process.env.DATABASE_URL;
      } else {
        process.env.DATABASE_URL = had;
      }
      vi.resetModules();
    }
  });
});
