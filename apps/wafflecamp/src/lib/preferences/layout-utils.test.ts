import { afterEach, describe, expect, it } from "vitest";

import {
  applyContentLayout,
  applyFont,
  applyNavbarStyle,
  applySidebarCollapsible,
  applySidebarVariant,
} from "./layout-utils";

afterEach(() => {
  const root = document.documentElement;
  root.removeAttribute("data-content-layout");
  root.removeAttribute("data-navbar-style");
  root.removeAttribute("data-sidebar-variant");
  root.removeAttribute("data-sidebar-collapsible");
  root.removeAttribute("data-font");
});

describe("applyContentLayout", () => {
  it("sets data-content-layout to 'centered'", () => {
    applyContentLayout("centered");
    expect(document.documentElement.getAttribute("data-content-layout")).toBe("centered");
  });

  it("sets data-content-layout to 'full-width'", () => {
    applyContentLayout("full-width");
    expect(document.documentElement.getAttribute("data-content-layout")).toBe("full-width");
  });
});

describe("applyNavbarStyle", () => {
  it("sets data-navbar-style to 'sticky'", () => {
    applyNavbarStyle("sticky");
    expect(document.documentElement.getAttribute("data-navbar-style")).toBe("sticky");
  });

  it("sets data-navbar-style to 'scroll'", () => {
    applyNavbarStyle("scroll");
    expect(document.documentElement.getAttribute("data-navbar-style")).toBe("scroll");
  });
});

describe("applySidebarVariant", () => {
  it("sets data-sidebar-variant", () => {
    applySidebarVariant("floating");
    expect(document.documentElement.getAttribute("data-sidebar-variant")).toBe("floating");
  });
});

describe("applySidebarCollapsible", () => {
  it("sets data-sidebar-collapsible", () => {
    applySidebarCollapsible("icon");
    expect(document.documentElement.getAttribute("data-sidebar-collapsible")).toBe("icon");
  });
});

describe("applyFont", () => {
  it("sets data-font", () => {
    applyFont("inter");
    expect(document.documentElement.getAttribute("data-font")).toBe("inter");
  });
});
