import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockFindFirst } = vi.hoisted(() => ({
  mockFindFirst: vi.fn(),
}));

vi.mock("../client", () => ({
  dbAdmin: {
    query: {
      organizations: {
        findFirst: (...args: unknown[]) => mockFindFirst(...args),
      },
    },
  },
}));

import { getOrgConfig } from "./org";

describe("getOrgConfig", () => {
  beforeEach(() => {
    mockFindFirst.mockReset();
  });

  it("returns organization row when found", async () => {
    mockFindFirst.mockResolvedValue({ id: "o1", name: "Camp", slug: "camp" });
    const row = await getOrgConfig("o1");
    expect(row).toMatchObject({ id: "o1", name: "Camp" });
    expect(mockFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ columns: expect.objectContaining({ tagline: true, description: true }) }),
    );
  });

  it("returns undefined when not found", async () => {
    mockFindFirst.mockResolvedValue(undefined);
    const row = await getOrgConfig("missing");
    expect(row).toBeUndefined();
  });
});
