import { beforeEach, describe, expect, it, vi } from "vitest";

const mockExecute = vi.hoisted(() => vi.fn());

vi.mock("./client", () => ({
  dbAdmin: { execute: (...args: unknown[]) => mockExecute(...args) },
}));

import { decodePublicId, encodePublicId, setHashidsSalt, shiftSharePath, shiftSharePathFromCode } from "./hashids";

describe("hashids helpers (PLA-346)", () => {
  beforeEach(() => {
    mockExecute.mockReset();
    process.env.PG_HASHIDS_SALT = "test-salt-playaos";
  });

  it("require salt from env", async () => {
    delete process.env.PG_HASHIDS_SALT;
    await expect(encodePublicId(42)).rejects.toThrow(/PG_HASHIDS_SALT/);
  });

  it("encodePublicId passes salt in the same SQL statement as id_encode (no set_config)", async () => {
    mockExecute.mockResolvedValueOnce([{ h: "yg6aD1" }]);
    await expect(encodePublicId(42)).resolves.toBe("yg6aD1");
    expect(mockExecute).toHaveBeenCalledTimes(1);
    const sqlArg = mockExecute.mock.calls[0]?.[0] as { queryChunks?: unknown[]; strings?: string[] } | string;
    // drizzle sql template — stringify for assertion
    const rendered = JSON.stringify(sqlArg);
    expect(rendered).toMatch(/id_encode/i);
    expect(rendered).toContain("test-salt-playaos");
    expect(rendered).not.toMatch(/set_config/i);
  });

  it("decodePublicId passes salt in the same SQL statement as id_decode", async () => {
    mockExecute.mockResolvedValueOnce([{ id: "42" }]);
    await expect(decodePublicId("yg6aD1")).resolves.toBe(42n);
    expect(mockExecute).toHaveBeenCalledTimes(1);
    const rendered = JSON.stringify(mockExecute.mock.calls[0]?.[0]);
    expect(rendered).toMatch(/id_decode/i);
    expect(rendered).toContain("test-salt-playaos");
    expect(rendered).not.toMatch(/set_config/i);
  });

  it("setHashidsSalt requires an explicit db executor (transaction-local only)", async () => {
    // @ts-expect-error — intentional: db is required so callers cannot set GUC then use another handle
    await expect(setHashidsSalt({})).rejects.toThrow(/requires opts\.db/);
  });

  it("shiftSharePath builds /s/{hash}", () => {
    expect(shiftSharePath("yg6aD1")).toBe("/s/yg6aD1");
  });

  it("shiftSharePathFromCode encodes then builds path", async () => {
    mockExecute.mockResolvedValueOnce([{ h: "yg6aD1" }]);
    await expect(shiftSharePathFromCode(42n)).resolves.toBe("/s/yg6aD1");
  });

  it("shiftSharePathFromCode returns null when public_code missing", async () => {
    await expect(shiftSharePathFromCode(null)).resolves.toBeNull();
    expect(mockExecute).not.toHaveBeenCalled();
  });
});
