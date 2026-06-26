import { describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/db", () => ({
  listPublicCamps: vi.fn(async () => [
    {
      id: "o1",
      name: "Camp X",
      slug: "camp-x",
      tagline: null,
      description: null,
      logoUrl: null,
      heroUrl: null,
      community: null,
    },
  ]),
}));

import { listPublicCamps } from "@playa-os/db";

import { publicDirectory } from "./directory";

describe("public directory endpoint", () => {
  it("lists public camps anonymously", async () => {
    const res = await publicDirectory.request("/");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { camps: Array<{ slug: string }> };
    expect(body.camps).toHaveLength(1);
    expect(body.camps[0].slug).toBe("camp-x");
  });

  it("passes the community + q filters through to the query", async () => {
    await publicDirectory.request("/?community=brc&q=yoga");
    expect(vi.mocked(listPublicCamps)).toHaveBeenCalledWith({ communitySlug: "brc", query: "yoga" });
  });
});
