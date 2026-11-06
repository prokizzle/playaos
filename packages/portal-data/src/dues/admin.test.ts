import { describe, expect, it, vi } from "vitest";

import { checkDuesCollectionScope } from "./admin";

function client(collection: { eventId: string | null; campYear: number | null } | undefined) {
  const findFirst = vi.fn().mockResolvedValue(collection);
  return { query: { duesCollections: { findFirst } } } as unknown as Parameters<typeof checkDuesCollectionScope>[0];
}

describe("checkDuesCollectionScope (ADR-132)", () => {
  it("reports a collection outside the organization as not found", async () => {
    expect(await checkDuesCollectionScope(client(undefined), "org-1", "col-1", { year: 2030 })).toBe("not_found");
  });

  it("accepts any collection of the organization when no scope is sent", async () => {
    expect(await checkDuesCollectionScope(client({ eventId: "ev-1", campYear: 2030 }), "org-1", "col-1")).toBe("ok");
  });

  it("matches an event scope on the collection's event only", async () => {
    const scope = { year: 2030, eventId: "ev-1" };
    expect(await checkDuesCollectionScope(client({ eventId: "ev-1", campYear: null }), "org-1", "c", scope)).toBe("ok");
    expect(await checkDuesCollectionScope(client({ eventId: "ev-2", campYear: 2030 }), "org-1", "c", scope)).toBe(
      "out_of_scope",
    );
    expect(await checkDuesCollectionScope(client({ eventId: null, campYear: 2030 }), "org-1", "c", scope)).toBe(
      "out_of_scope",
    );
  });

  it("matches an annual scope only on a same-year collection with no event", async () => {
    const scope = { year: 2030 };
    expect(await checkDuesCollectionScope(client({ eventId: null, campYear: 2030 }), "org-1", "c", scope)).toBe("ok");
    expect(await checkDuesCollectionScope(client({ eventId: null, campYear: 2029 }), "org-1", "c", scope)).toBe(
      "out_of_scope",
    );
    expect(await checkDuesCollectionScope(client({ eventId: "ev-1", campYear: 2030 }), "org-1", "c", scope)).toBe(
      "out_of_scope",
    );
  });
});
