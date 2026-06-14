import { describe, expect, it } from "vitest";

import { buildAuthPopupFeatures, buildAuthPopupUrl } from "../auth-popup";

describe("auth popup helpers", () => {
  it("builds encoded authorize URLs", () => {
    expect(buildAuthPopupUrl("camp key", "https://example.com/path")).toBe(
      "https://auth.playaos.app/embed/authorize?camp_key=camp%20key&origin=https%3A%2F%2Fexample.com%2Fpath",
    );
  });

  it("centers popup features for the provided screen size", () => {
    expect(buildAuthPopupFeatures({ width: 1280, height: 800 })).toBe("popup,width=480,height=640,left=400,top=80");
  });
});
