import { afterEach, describe, expect, it } from "vitest";

import { closeMobileDrawer } from "./drawer";

describe("closeMobileDrawer", () => {
  afterEach(() => {
    for (const el of document.querySelectorAll("input.drawer-toggle")) el.remove();
  });

  it("unchecks the drawer-toggle checkbox", () => {
    const toggle = document.createElement("input");
    toggle.type = "checkbox";
    toggle.className = "drawer-toggle";
    toggle.checked = true;
    document.body.appendChild(toggle);

    closeMobileDrawer();

    expect(toggle.checked).toBe(false);
  });

  it("is a no-op when no drawer-toggle exists", () => {
    expect(() => closeMobileDrawer()).not.toThrow();
  });
});
