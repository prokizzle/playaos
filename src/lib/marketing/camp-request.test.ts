import { describe, expect, it } from "vitest";

import { CAMP_REQUEST_MAILTO } from "./camp-request";

describe("CAMP_REQUEST_MAILTO", () => {
  it("is a mailto link to the PlayaOS inbox with an encoded subject", () => {
    expect(CAMP_REQUEST_MAILTO).toBe("mailto:hello@playaos.app?subject=Request%20a%20camp%20on%20PlayaOS");
  });
});
