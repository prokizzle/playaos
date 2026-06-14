import { describe, expect, it } from "vitest";

import { selectRequiredChannelScope } from "./realtime-channels";

describe("selectRequiredChannelScope", () => {
  it("leaves heartbeat open to any authenticated key", () => {
    expect(selectRequiredChannelScope("heartbeat")).toBeNull();
  });

  it("maps domain channels to read scopes", () => {
    expect(selectRequiredChannelScope("dues.updates")).toBe("dues:read");
    expect(selectRequiredChannelScope("members.joined")).toBe("members:read");
    expect(selectRequiredChannelScope("applications.submitted")).toBe("applications:read");
  });
});
