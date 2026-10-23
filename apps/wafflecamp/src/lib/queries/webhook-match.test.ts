import { describe, expect, it } from "vitest";

import { lastTen, rankCandidatesForWebhook } from "./webhook-match";

describe("lastTen", () => {
  it("returns the last 10 digits of a normalized phone", () => {
    expect(lastTen("+1 818 555 0147")).toBe("8185550147");
    expect(lastTen("(818) 555-0147")).toBe("8185550147");
    expect(lastTen("18185550147")).toBe("8185550147");
  });
  it("returns null for null or too-short phones", () => {
    expect(lastTen(null)).toBeNull();
    expect(lastTen("555-0147")).toBeNull();
  });
});

describe("rankCandidatesForWebhook", () => {
  const profiles = [
    {
      id: "p1",
      name: "Theo Sadowski",
      email: "theo.sadowski@example.com",
      phone: "+13105550182",
      first_name: "Theo",
      last_name: "Sadowski",
      status: "active",
      created_at: "2026-01-01",
    },
    {
      id: "p2",
      name: "Theo Lehrer",
      email: "blehrer@example.com",
      phone: null,
      first_name: "Theo",
      last_name: "Lehrer",
      status: "active",
      created_at: "2026-02-01",
    },
    {
      id: "p3",
      name: "Sandra Sadowski",
      email: "sandra@example.com",
      phone: "+18185550147",
      first_name: "Sandra",
      last_name: "Sadowski",
      status: "active",
      created_at: "2026-03-01",
    },
  ];

  function makeStub(rows: typeof profiles) {
    return {
      from(table: string) {
        if (table !== "profiles") throw new Error(`unexpected table ${table}`);
        return {
          select: () => ({
            or: () => ({
              limit: () => Promise.resolve({ data: rows, error: null }),
            }),
          }),
        };
      },
    };
  }

  it("ranks exact name + phone above name-only", async () => {
    // biome-ignore lint/suspicious/noExplicitAny: stub shape simpler than full client
    const result = await rankCandidatesForWebhook(makeStub(profiles) as any, {
      firstName: "Theo",
      lastName: "Sadowski",
      phone: "+18185550147",
    });
    expect(result[0].id).toBe("p1"); // exact name
    expect(result.map((c) => c.id)).toContain("p3"); // phone match
  });

  it("falls back to first-name-only match when last name doesn't fit", async () => {
    // biome-ignore lint/suspicious/noExplicitAny: stub shape simpler than full client
    const result = await rankCandidatesForWebhook(makeStub(profiles) as any, {
      firstName: "Theo",
      lastName: null,
      phone: null,
    });
    expect(result.find((c) => c.id === "p2")).toBeDefined();
    expect(result.find((c) => c.id === "p2")?.signals.name).toBe("partial");
  });

  it("flags exact phone match in signals.phone", async () => {
    // biome-ignore lint/suspicious/noExplicitAny: stub shape simpler than full client
    const result = await rankCandidatesForWebhook(makeStub(profiles) as any, {
      firstName: "Whoever",
      lastName: "Idontknow",
      phone: "+18185550147",
    });
    const match = result.find((c) => c.id === "p3");
    expect(match?.signals.phone).toBe("exact");
  });

  it("returns empty when payload has no usable signals", async () => {
    // biome-ignore lint/suspicious/noExplicitAny: stub shape simpler than full client
    const result = await rankCandidatesForWebhook(makeStub(profiles) as any, {
      firstName: null,
      lastName: null,
      phone: null,
    });
    expect(result).toEqual([]);
  });
});
