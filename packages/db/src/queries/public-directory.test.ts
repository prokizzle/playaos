import { describe, expect, it, vi } from "vitest";

const mockRows = [
  {
    id: "o1",
    name: "Camp X",
    slug: "camp-x",
    tagline: "t",
    description: "d",
    logoUrl: null,
    heroUrl: null,
    communityName: "BRC",
    communitySlug: "brc",
  },
  {
    id: "o2",
    name: "Camp Y",
    slug: "camp-y",
    tagline: null,
    description: null,
    logoUrl: null,
    heroUrl: null,
    communityName: null,
    communitySlug: null,
  },
];

const chain = {
  from: () => chain,
  leftJoin: () => chain,
  where: () => chain,
  orderBy: () => Promise.resolve(mockRows),
};

vi.mock("../client", () => ({ dbAdmin: { select: () => chain } }));

import { listPublicCamps } from "./public-directory";

describe("listPublicCamps", () => {
  it("maps rows to PublicCamp with a nested community (or null)", async () => {
    const camps = await listPublicCamps();
    expect(camps).toHaveLength(2);
    expect(camps[0]).toMatchObject({ id: "o1", slug: "camp-x", community: { name: "BRC", slug: "brc" } });
    expect(camps[1].community).toBeNull();
  });
});
