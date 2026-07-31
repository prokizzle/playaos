import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const select = vi.hoisted(() => vi.fn());

vi.mock("@playa-os/db/client", () => ({ dbAdmin: { select } }));

import { getApplicationCapacityForOrg, getCampCapacity } from "./capacity";

describe("application capacity", () => {
  beforeEach(() => {
    vi.stubEnv("CAMP_CAPACITY", "0");
    select.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("treats invalid capacity configuration as unlimited", () => {
    vi.stubEnv("CAMP_CAPACITY", "not-a-number");

    expect(getCampCapacity()).toBe(0);
  });

  it("does not query approved applications when capacity is unlimited", async () => {
    await expect(getApplicationCapacityForOrg("org-1")).resolves.toEqual({
      atCapacity: false,
      current: 0,
      limit: 0,
    });
    expect(select).not.toHaveBeenCalled();
  });
});
