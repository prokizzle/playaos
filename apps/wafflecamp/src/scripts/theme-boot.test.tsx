import type { ReactElement } from "react";

import { afterEach, describe, expect, it, vi } from "vitest";

import { ThemeBootScript } from "./theme-boot";

const originalNodeEnv = process.env.NODE_ENV;

function renderBootScriptHtml(): string {
  const element = ThemeBootScript() as ReactElement<{ dangerouslySetInnerHTML: { __html: string } }>;
  return element.props.dangerouslySetInnerHTML.__html;
}

describe("ThemeBootScript", () => {
  afterEach(() => {
    vi.stubEnv("NODE_ENV", originalNodeEnv);
  });

  it("does not leave the DaisyUI theme localStorage read with an empty catch", () => {
    const html = renderBootScriptHtml();

    expect(html).toContain('var savedTheme = readLocal("theme");');
    expect(html).not.toContain("catch (e) {}");
  });

  it("logs localStorage read failures only in development", () => {
    vi.stubEnv("NODE_ENV", "development");
    expect(renderBootScriptHtml()).toContain("var SHOULD_REPORT_STORAGE_READ_ERRORS = true;");

    vi.stubEnv("NODE_ENV", "production");
    expect(renderBootScriptHtml()).toContain("var SHOULD_REPORT_STORAGE_READ_ERRORS = false;");
  });
});
