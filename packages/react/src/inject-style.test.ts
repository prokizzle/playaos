// @vitest-environment jsdom

import { afterEach, describe, expect, it } from "vitest";

import { injectStyle } from "./inject-style";

describe("injectStyle", () => {
  afterEach(() => {
    document.head.innerHTML = "";
  });

  it("appends a style element keyed by id", () => {
    injectStyle(".playaos-form { color: red; }", "playaos-application-form-css");

    const el = document.getElementById("playaos-application-form-css");
    expect(el?.tagName).toBe("STYLE");
    expect(el?.textContent).toBe(".playaos-form { color: red; }");
  });

  it("is idempotent — a second call with the same key does not duplicate the tag", () => {
    injectStyle(".one {}", "playaos-application-form-css");
    injectStyle(".two {}", "playaos-application-form-css");

    expect(document.querySelectorAll("#playaos-application-form-css")).toHaveLength(1);
    expect(document.getElementById("playaos-application-form-css")?.textContent).toBe(".one {}");
  });

  it("no-ops on empty css", () => {
    injectStyle("", "playaos-application-form-css");
    expect(document.getElementById("playaos-application-form-css")).toBeNull();
  });
});
