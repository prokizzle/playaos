import { describe, expect, it } from "vitest";

import { buildInitials, buildPhotoSrc, computeHasSocials } from "./directory-profile-card.selectors";

describe("buildInitials", () => {
  it("returns first two initials from a full name", () => {
    expect(buildInitials("Alice Smith")).toBe("AS");
  });

  it("returns single initial for a single name", () => {
    expect(buildInitials("Alice")).toBe("A");
  });

  it("returns empty string for null", () => {
    expect(buildInitials(null)).toBe("");
  });

  it("returns empty string for undefined", () => {
    expect(buildInitials(undefined)).toBe("");
  });

  it("uppercases initials", () => {
    expect(buildInitials("alice smith")).toBe("AS");
  });
});

describe("buildPhotoSrc", () => {
  it("returns profilePhotoPath when set", () => {
    expect(buildPhotoSrc("/photos/alice.jpg", "https://gravatar.com/avatar/abc")).toBe("/photos/alice.jpg");
  });

  it("falls back to gravatarUrl when profilePhotoPath is null", () => {
    expect(buildPhotoSrc(null, "https://gravatar.com/avatar/abc")).toBe("https://gravatar.com/avatar/abc");
  });

  it("returns empty string when both are null", () => {
    expect(buildPhotoSrc(null, null)).toBe("");
  });
});

describe("computeHasSocials", () => {
  it("returns true when socials enabled and at least one handle is set", () => {
    expect(computeHasSocials(true, { instagram: "sparkle" })).toBe(true);
  });

  it("returns false when showSocials is false", () => {
    expect(computeHasSocials(false, { instagram: "sparkle" })).toBe(false);
  });

  it("returns false when socialMedia is null", () => {
    expect(computeHasSocials(true, null)).toBe(false);
  });

  it("returns false when all handles are empty strings", () => {
    expect(computeHasSocials(true, { instagram: "", twitter: "  " })).toBe(false);
  });

  it("returns false when showSocials is null", () => {
    expect(computeHasSocials(null, { instagram: "sparkle" })).toBe(false);
  });
});
