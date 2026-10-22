import { expect, it } from "vitest";

import { GET } from "./route";

it("returns an explicit retirement response without reading the mirror", async () => {
  const response = GET();
  expect(response.status).toBe(410);
  expect(await response.json()).toMatchObject({ code: "BURNING_MAN_DISCOVERY_RETIRED" });
});
