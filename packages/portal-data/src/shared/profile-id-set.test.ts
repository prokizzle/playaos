import { describe, expect, it } from "vitest";

import { ProfileIdSet } from "./profile-id-set";

const A = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";

describe("ProfileIdSet (playa-0i3qp.11.2.55)", () => {
  it("normalizes ids seeded through the constructor and yields them lowercase", () => {
    const set = new ProfileIdSet([A.toUpperCase(), A]);
    expect(set.size).toBe(1);
    expect([...set]).toEqual([A]);
  });

  it("answers has() and delete() for either case", () => {
    const set = new ProfileIdSet();
    set.add(A.toUpperCase());
    expect(set.has(A)).toBe(true);
    expect(set.has(A.toUpperCase())).toBe(true);
    expect(set.delete(A.toUpperCase())).toBe(true);
    expect(set.size).toBe(0);
  });
});
