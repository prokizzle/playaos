import { describe, expect, it } from "vitest";

import { adminReadOrFallback } from "./admin-read";
import { AuthError, ForbiddenError, NotFoundError, ValidationError } from "./errors";

describe("adminReadOrFallback (PLA-1084)", () => {
  it("returns the fn result on success", async () => {
    await expect(adminReadOrFallback(async () => [1, 2], [])).resolves.toEqual([1, 2]);
  });

  it("returns fallback on ForbiddenError", async () => {
    await expect(
      adminReadOrFallback(async () => {
        throw new ForbiddenError("nope");
      }, []),
    ).resolves.toEqual([]);
  });

  it("returns fallback on AuthError", async () => {
    await expect(
      adminReadOrFallback(async () => {
        throw new AuthError("unauthenticated");
      }, null),
    ).resolves.toBeNull();
  });

  it("rethrows NotFoundError", async () => {
    await expect(
      adminReadOrFallback(async () => {
        throw new NotFoundError("row");
      }, null),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("rethrows ValidationError", async () => {
    await expect(
      adminReadOrFallback(async () => {
        throw new ValidationError("bad");
      }, 0),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("rethrows generic Errors", async () => {
    await expect(
      adminReadOrFallback(async () => {
        throw new Error("boom");
      }, []),
    ).rejects.toThrow("boom");
  });
});
