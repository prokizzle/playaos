import { describe, expect, it } from "vitest";

import { getMinimumTierForTransport, isTierAllowedForTransport } from "./camp-info";

describe("getMinimumTierForTransport", () => {
  it("returns supporter for burner_air", () => {
    expect(getMinimumTierForTransport("burner_air")).toBe("supporter");
  });

  it("returns supporter for private_plane", () => {
    expect(getMinimumTierForTransport("private_plane")).toBe("supporter");
  });

  it("returns null for personal_vehicle", () => {
    expect(getMinimumTierForTransport("personal_vehicle")).toBeNull();
  });

  it("returns null for null", () => {
    expect(getMinimumTierForTransport(null)).toBeNull();
  });

  it("returns null for undefined", () => {
    expect(getMinimumTierForTransport(undefined)).toBeNull();
  });
});

describe("isTierAllowedForTransport", () => {
  it("allows supporter for burner_air", () => {
    expect(isTierAllowedForTransport("supporter", "burner_air")).toBe(true);
  });

  it("allows patron for private_plane", () => {
    expect(isTierAllowedForTransport("patron", "private_plane")).toBe(true);
  });

  it("rejects base for burner_air", () => {
    expect(isTierAllowedForTransport("base", "burner_air")).toBe(false);
  });

  it("rejects standard for private_plane", () => {
    expect(isTierAllowedForTransport("standard", "private_plane")).toBe(false);
  });

  it("allows base for personal_vehicle (no restriction)", () => {
    expect(isTierAllowedForTransport("base", "personal_vehicle")).toBe(true);
  });

  it("allows base when transport_mode is null", () => {
    expect(isTierAllowedForTransport("base", null)).toBe(true);
  });
});
