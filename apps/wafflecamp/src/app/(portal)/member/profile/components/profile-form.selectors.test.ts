import { describe, expect, it } from "vitest";

import { deriveDirectoryDisplayName } from "./profile-form.selectors";

describe("deriveDirectoryDisplayName", () => {
  it('returns short name for pref "name"', () => {
    expect(deriveDirectoryDisplayName("Alice", "Smith", "name", null)).toBe("Alice S.");
  });

  it("returns first name only when no last name", () => {
    expect(deriveDirectoryDisplayName("Alice", "", "name", null)).toBe("Alice");
  });

  it('returns "Unknown" when both names are empty', () => {
    expect(deriveDirectoryDisplayName("", "", "name", null)).toBe("Unknown");
  });

  it('pref "playa_name" returns playa name when set', () => {
    expect(deriveDirectoryDisplayName("Alice", "Smith", "playa_name", "Sparkle")).toBe("Sparkle");
  });

  it('pref "playa_name" falls back to short name when playa is empty', () => {
    expect(deriveDirectoryDisplayName("Alice", "Smith", "playa_name", "")).toBe("Alice S.");
  });

  it('pref "playa_name" falls back to short name when playa is null', () => {
    expect(deriveDirectoryDisplayName("Alice", "Smith", "playa_name", null)).toBe("Alice S.");
  });

  it('pref "both" returns combined name when playa is set', () => {
    expect(deriveDirectoryDisplayName("Alice", "Smith", "both", "Sparkle")).toBe('Alice S. "Sparkle"');
  });

  it('pref "both" returns short name when playa is empty', () => {
    expect(deriveDirectoryDisplayName("Alice", "Smith", "both", "  ")).toBe("Alice S.");
  });

  it('pref "both" returns short name when playa is null', () => {
    expect(deriveDirectoryDisplayName("Alice", "Smith", "both", null)).toBe("Alice S.");
  });

  it("handles whitespace-padded playa name by trimming", () => {
    expect(deriveDirectoryDisplayName("Alice", "Smith", "playa_name", "  Sparkle  ")).toBe("Sparkle");
  });
});
