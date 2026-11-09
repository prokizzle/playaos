import { beforeEach, describe, expect, it, vi } from "vitest";

const { findFirst, getActiveCampYear } = vi.hoisted(() => ({
  findFirst: vi.fn(),
  getActiveCampYear: vi.fn(),
}));

vi.mock("@playa-os/db/client", () => ({ dbAdmin: { query: { organizations: { findFirst } } } }));
vi.mock("@playa-os/db/schema", () => ({ organizations: { id: "id" } }));
vi.mock("../queries/active-year", () => ({ getActiveCampYear }));

import { getWaiverVars } from "./vars";

beforeEach(() => {
  findFirst.mockReset().mockResolvedValue({ name: "Camp Waffle" });
  getActiveCampYear.mockReset().mockResolvedValue(2099);
});

describe("getWaiverVars (playa-0i3qp.11.4.8)", () => {
  it("uses event A's year, not the active camp year", async () => {
    await expect(getWaiverVars("org-1", { kind: "event", eventId: "event-a", year: 2031 })).resolves.toEqual({
      campName: "Camp Waffle",
      eventYear: 2031,
    });
    expect(getActiveCampYear).not.toHaveBeenCalled();
  });

  it("uses the annual scope's year", async () => {
    await expect(getWaiverVars("org-1", { kind: "annual", year: 2030 })).resolves.toMatchObject({ eventYear: 2030 });
    expect(getActiveCampYear).not.toHaveBeenCalled();
  });

  it("requires a scope", () => {
    // @ts-expect-error -- a scope is required: no active-year default remains.
    void (() => getWaiverVars("org-1"));
  });

  it("returns an empty camp name for an unknown org", async () => {
    findFirst.mockResolvedValue(undefined);
    await expect(getWaiverVars("org-1", { kind: "annual", year: 2030 })).resolves.toEqual({
      campName: "",
      eventYear: 2030,
    });
  });
});
