import { describe, expect, it } from "vitest";

import { resolveAppearance, variablesToStyle } from "./appearance";

describe("resolveAppearance", () => {
  it("returns empty maps when appearance is undefined", () => {
    const r = resolveAppearance(undefined);
    expect(r.elements).toEqual({});
    expect(r.variables).toEqual({});
  });

  it("returns empty maps when appearance is an empty object", () => {
    const r = resolveAppearance({});
    expect(r.elements).toEqual({});
    expect(r.variables).toEqual({});
  });

  it("returns the SAME shared frozen object when appearance is empty (no extra allocation per render)", () => {
    // Hot path optimization — Provider re-renders shouldn't churn through
    // new {} objects on every call when the consumer didn't pass anything.
    const a = resolveAppearance(undefined);
    const b = resolveAppearance({});
    expect(a).toBe(b);
  });

  it("forwards elements when set, defaulting variables to {}", () => {
    const r = resolveAppearance({ elements: { card: "rounded-2xl" } });
    expect(r.elements).toEqual({ card: "rounded-2xl" });
    expect(r.variables).toEqual({});
  });

  it("forwards variables when set, defaulting elements to {}", () => {
    const r = resolveAppearance({ variables: { colorPrimary: "#ff0066" } });
    expect(r.variables).toEqual({ colorPrimary: "#ff0066" });
    expect(r.elements).toEqual({});
  });
});

describe("variablesToStyle", () => {
  it("emits `display: contents` so the wrapper doesn't perturb consumer layouts", () => {
    const style = variablesToStyle({}) as Record<string, string>;
    expect(style.display).toBe("contents");
  });

  it("converts camelCase keys to kebab-case CSS custom properties prefixed with --playaos-", () => {
    const style = variablesToStyle({ colorPrimary: "#ff0066", borderRadiusSm: "4px" }) as Record<string, string>;
    expect(style["--playaos-color-primary"]).toBe("#ff0066");
    expect(style["--playaos-border-radius-sm"]).toBe("4px");
  });

  it("passes already-kebab-cased keys through unchanged (idempotent)", () => {
    const style = variablesToStyle({ "color-primary": "#abc" }) as Record<string, string>;
    expect(style["--playaos-color-primary"]).toBe("#abc");
  });

  it("emits a stable display:contents wrapper even with no variables", () => {
    const style = variablesToStyle({});
    expect(Object.keys(style)).toEqual(["display"]);
  });
});
