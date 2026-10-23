import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchDustjunkieReservations } from "./client";

describe("fetchDustjunkieReservations", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("calls the camp-scoped entities URL and parses the renter array", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response(
          JSON.stringify([
            { id: "r1", email: "a@b.com", first_name: "A", payment_amount: 100, extra_field: "ignored" },
          ]),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      );

    const result = await fetchDustjunkieReservations({ appId: "app1", campId: "camp1" });

    const calledUrl = fetchMock.mock.calls[0][0] as string;
    expect(calledUrl).toContain("/apps/app1/entities/Renter?q=");
    expect(calledUrl).toContain(encodeURIComponent(JSON.stringify({ camp_id: "camp1" })));
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ id: "r1", email: "a@b.com" });
  });

  it("throws on a non-2xx response", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("nope", { status: 500 }));
    await expect(fetchDustjunkieReservations()).rejects.toThrow(/500/);
  });

  it("throws when the payload is not an array of renters", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ message: "not an array" }), { status: 200 }),
    );
    await expect(fetchDustjunkieReservations()).rejects.toThrow();
  });
});
