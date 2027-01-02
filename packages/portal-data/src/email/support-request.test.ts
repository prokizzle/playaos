import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getCampBranding: vi.fn() }));

vi.mock("../config/camp", () => ({ getCampBranding: mocks.getCampBranding }));

import { getSupportContactEmail } from "./support-request";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getSupportContactEmail", () => {
  it("returns the configured address", () => {
    mocks.getCampBranding.mockReturnValue({ contactEmail: "support@playaos.app" });
    expect(getSupportContactEmail()).toBe("support@playaos.app");
  });

  it.each([
    ["the placeholder", "info@example.com"],
    ["an empty value", ""],
  ])("returns null for %s", (_label, contactEmail) => {
    mocks.getCampBranding.mockReturnValue({ contactEmail });
    // The page renders its mailto: link off this, so a non-null placeholder would put a dead
    // address in front of every visitor.
    expect(getSupportContactEmail()).toBeNull();
  });
});
