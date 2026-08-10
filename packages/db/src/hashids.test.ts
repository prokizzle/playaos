import { beforeEach, describe, expect, it, vi } from "vitest";

const mockExecute = vi.hoisted(() => vi.fn());

vi.mock("./client", () => ({
  dbAdmin: { execute: (...args: unknown[]) => mockExecute(...args) },
}));

import { decodePublicId, encodePublicId, setHashidsSalt, shiftSharePath } from "./hashids";

describe("hashids helpers (PLA-346)", () => {
  beforeEach(() => {
    mockExecute.mockReset();
    process.env.PG_HASHIDS_SALT = "test-salt-playaos";
  });

  it("setHashidsSalt requires env salt", async () => {
    delete process.env.PG_HASHIDS_SALT;
    await expect(setHashidsSalt()).rejects.toThrow(/PG_HASHIDS_SALT/);
  });

  it("encodePublicId returns hash from RPC", async () => {
    mockExecute
      .mockResolvedValueOnce([]) // set_config
      .mockResolvedValueOnce([{ h: "Mj3kQx" }]);
    await expect(encodePublicId(42)).resolves.toBe("Mj3kQx");
  });

  it("decodePublicId returns bigint", async () => {
    mockExecute.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: "42" }]);
    await expect(decodePublicId("Mj3kQx")).resolves.toBe(42n);
  });

  it("shiftSharePath builds /s/{hash}", () => {
    expect(shiftSharePath("Mj3kQx")).toBe("/s/Mj3kQx");
  });
});
