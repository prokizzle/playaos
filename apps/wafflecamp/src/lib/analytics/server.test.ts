import { describe, expect, it } from "vitest";

import { identify, track, trackNoop } from "./server";

describe("analytics server no-ops", () => {
  it("keeps identify callable while no destination is configured", () => {
    expect(identify("user-1", { email: "user@example.com" })).toBeUndefined();
  });

  it("keeps track callable while no destination is configured", () => {
    expect(track("user-1", "Event Happened", { ok: true })).toBeUndefined();
  });

  it("keeps trackNoop callable", () => {
    expect(trackNoop()).toBeUndefined();
  });
});
