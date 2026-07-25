import { beforeEach, describe, expect, it, vi } from "vitest";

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

// Rows the terminal step resolves to — swapped per-test via `resolveRows`.
let resolveRows: typeof mockRows = mockRows;
// Captured argument passed to the terminal `.limit(n)` (or null when unused).
let limitArg: number | null = null;

const chain = {
  from: () => chain,
  leftJoin: () => chain,
  where: () => chain,
  // `listPublicCamps` without a limit resolves here.
  orderBy: () => {
    const p: Promise<typeof mockRows> & { limit?: (n: number) => Promise<typeof mockRows> } =
      Promise.resolve(resolveRows);
    // `listPublicCamps` with a limit awaits `orderBy(...).limit(n)`.
    p.limit = (n: number) => {
      limitArg = n;
      return Promise.resolve(resolveRows);
    };
    return p;
  },
  // `getPublicCampBySlug` chains `where(...).limit(1)`.
  limit: (n: number) => {
    limitArg = n;
    return Promise.resolve(resolveRows);
  },
};

vi.mock("../client", () => ({ dbAdmin: { select: () => chain } }));

import { getPublicCampBySlug, listPublicCamps } from "./public-directory";

beforeEach(() => {
  resolveRows = mockRows;
  limitArg = null;
});

describe("listPublicCamps", () => {
  it("maps rows to PublicCamp with a nested community (or null)", async () => {
    const camps = await listPublicCamps();
    expect(camps).toHaveLength(2);
    expect(camps[0]).toMatchObject({ id: "o1", slug: "camp-x", community: { name: "BRC", slug: "brc" } });
    expect(camps[1].community).toBeNull();
    expect(limitArg).toBeNull();
  });

  it("applies the limit to the query when provided", async () => {
    const camps = await listPublicCamps({ limit: 5 });
    expect(limitArg).toBe(5);
    expect(camps).toHaveLength(2);
  });

  it("does not apply a limit when omitted", async () => {
    await listPublicCamps({ query: "x" });
    expect(limitArg).toBeNull();
  });
});

describe("getPublicCampBySlug", () => {
  it("returns the mapped camp when a public row is found", async () => {
    resolveRows = [mockRows[0]];
    const camp = await getPublicCampBySlug("camp-x");
    expect(camp).toMatchObject({ id: "o1", slug: "camp-x", community: { name: "BRC", slug: "brc" } });
    expect(limitArg).toBe(1);
  });

  it("returns null when no matching public camp exists", async () => {
    resolveRows = [];
    const camp = await getPublicCampBySlug("missing");
    expect(camp).toBeNull();
  });
});
