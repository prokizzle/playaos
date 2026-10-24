import { expect, it } from "vitest";

import { toggleProfileDietary } from "./profile-options";

it("keeps the none dietary choice exclusive without inventing a default", () => {
  expect(toggleProfileDietary(["vegan"], "none")).toEqual(["none"]);
  expect(toggleProfileDietary(["none"], "vegan")).toEqual(["vegan"]);
  expect(toggleProfileDietary(["vegan"], "vegan")).toEqual([]);
});
