import { describe, expect, it } from "vitest";

import { publicPlaya } from "./playa";

describe("retired Burning Man reference API", () => {
  it.each(["/events", "/art", "/camps", "/stats", "/similar/camps", "/similar/events"])(
    "retires %s without mirror access",
    async (path) => {
      const response = await publicPlaya.request(path);
      expect(response.status).toBe(410);
      expect(await response.json()).toMatchObject({ code: "BURNING_MAN_DISCOVERY_RETIRED" });
    },
  );
});
