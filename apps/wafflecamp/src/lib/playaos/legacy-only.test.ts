import { afterEach, describe, expect, it, vi } from "vitest";

const backendFlag = vi.hoisted(() => ({ backend: "legacy" as "legacy" | "playaos" }));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => backendFlag.backend }));

import { assertLegacyBackend, PlayaosDeferredError } from "./legacy-only";

describe("assertLegacyBackend", () => {
  afterEach(() => {
    backendFlag.backend = "legacy";
  });

  it("is a no-op on the legacy backend", () => {
    expect(() => assertLegacyBackend("Feature")).not.toThrow();
  });

  it("throws a typed PlayaosDeferredError naming the feature on the playaos backend", () => {
    backendFlag.backend = "playaos";

    const error = (() => {
      try {
        assertLegacyBackend("Account deletion");
      } catch (caught) {
        return caught;
      }
      return null;
    })();

    expect(error).toBeInstanceOf(PlayaosDeferredError);
    expect((error as PlayaosDeferredError).feature).toBe("Account deletion");
    expect((error as PlayaosDeferredError).name).toBe("PlayaosDeferredError");
    expect((error as Error).message).toMatch(/Account deletion .*PLAYAOS_BACKEND=playaos/);
  });
});
