// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";

import type { OrgConfig } from "../config";
// Importing the entry point self-registers the custom elements (side effect).
import "../index";

function baseConfig(over: Partial<OrgConfig> = {}): OrgConfig {
  return {
    org: { name: "Test Camp", slug: "test-camp" },
    stripe: { publishableKey: null },
    theme: { primaryColor: null, fontFamily: null },
    features: { dues: true, directory: true, apply: true },
    dues: { widgets: [] },
    ...over,
  };
}

// Render directly (bypassing the network config fetch in connectedCallback).
function renderDues(config: OrgConfig): HTMLElement {
  const el = document.createElement("playaos-dues") as HTMLElement & { render: (c: OrgConfig) => void };
  el.render(config);
  return el;
}

describe("<playaos-dues>", () => {
  // The Givebutter loader is idempotent by src; remove it between tests so each
  // mount appends a fresh script (with its own error listener).
  afterEach(() => {
    document.head.querySelector('script[src*="givebutter"]')?.remove();
  });

  it("is registered as a custom element", () => {
    expect(customElements.get("playaos-dues")).toBeDefined();
  });

  it("shows a disabled message and no widget when dues is off", () => {
    const el = renderDues(baseConfig({ features: { dues: false, directory: true, apply: true } }));
    expect(el.shadowRoot?.textContent).toContain("Feature is disabled");
    expect(el.shadowRoot?.querySelector("givebutter-widget")).toBeNull();
  });

  it("shows a not-configured message when there are no dues widgets", () => {
    const el = renderDues(baseConfig({ dues: { widgets: [] } }));
    expect(el.shadowRoot?.textContent).toContain("isn't set up yet");
    expect(el.shadowRoot?.querySelector("givebutter-widget")).toBeNull();
  });

  it("mounts the Givebutter widget directly for a single tier", () => {
    const el = renderDues(baseConfig({ dues: { widgets: [{ tierKey: "default", widgetId: "abc123", label: null }] } }));
    const gb = el.shadowRoot?.querySelector("givebutter-widget");
    expect(gb).not.toBeNull();
    expect(gb?.getAttribute("id")).toBe("abc123");
    expect(el.shadowRoot?.querySelector("[role='group']")).toBeNull();
  });

  it("renders a tier selector for multiple tiers and mounts the chosen widget on click", () => {
    const el = renderDues(
      baseConfig({
        dues: {
          widgets: [
            { tierKey: "base", widgetId: "base01", label: "Base" },
            { tierKey: "supporter", widgetId: "sup02", label: "Supporter" },
          ],
        },
      }),
    );
    const buttons = el.shadowRoot?.querySelectorAll<HTMLButtonElement>("[role='group'] button");
    expect(buttons?.length).toBe(2);
    expect(buttons?.[0].textContent).toBe("Base");
    expect(el.shadowRoot?.querySelector("givebutter-widget")).toBeNull();

    buttons?.[1].click();
    expect(el.shadowRoot?.querySelector("givebutter-widget")?.getAttribute("id")).toBe("sup02");
  });

  it("filters out widgets whose id has no alphanumeric characters", () => {
    const el = renderDues(baseConfig({ dues: { widgets: [{ tierKey: "default", widgetId: "@@@", label: null }] } }));
    expect(el.shadowRoot?.textContent).toContain("isn't set up yet");
    expect(el.shadowRoot?.querySelector("givebutter-widget")).toBeNull();
  });

  it("shows a fallback message when the Givebutter script fails to load", () => {
    const el = renderDues(baseConfig({ dues: { widgets: [{ tierKey: "default", widgetId: "abc123", label: null }] } }));
    const script = document.head.querySelector<HTMLScriptElement>('script[src*="givebutter"]');
    expect(script).not.toBeNull();
    script?.dispatchEvent(new Event("error"));
    expect(el.shadowRoot?.textContent).toContain("failed to load");
    expect(el.shadowRoot?.querySelector("givebutter-widget")).toBeNull();
  });

  it("notifies every mounted widget when the shared script fails (no dropped mounts)", () => {
    const cfg = baseConfig({ dues: { widgets: [{ tierKey: "default", widgetId: "abc123", label: null }] } });
    const first = renderDues(cfg);
    const second = renderDues(cfg);
    const script = document.head.querySelector<HTMLScriptElement>('script[src*="givebutter"]');
    expect(script).not.toBeNull();

    script?.dispatchEvent(new Event("error"));

    expect(first.shadowRoot?.textContent).toContain("failed to load");
    expect(second.shadowRoot?.textContent).toContain("failed to load");
  });
});
