import { describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/shared/playa", () => ({
  fetchPlayaEvents: vi.fn(async () => [{ id: "e1", title: "Sunrise yoga" }]),
  fetchPlayaArt: vi.fn(async () => [{ id: "a1", name: "The Man" }]),
}));

import { publicPlaya } from "./playa";

describe("public playa endpoints", () => {
  it("serves events anonymously", async () => {
    const res = await publicPlaya.request("/events");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ events: [{ id: "e1", title: "Sunrise yoga" }] });
  });

  it("serves art anonymously", async () => {
    const res = await publicPlaya.request("/art");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ art: [{ id: "a1", name: "The Man" }] });
  });
});
