// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import type { OrgConfig } from "../config";

vi.mock("../dues-status", () => ({ getMyDuesStatus: vi.fn() }));
vi.mock("../directory", () => ({ getDirectory: vi.fn() }));

import { getDirectory } from "../directory";
import { getMyDuesStatus } from "../dues-status";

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

// Render with camp-key set so the status-section click handler has a campKey.
function renderDuesWithKey(campKey: string, config: OrgConfig): HTMLElement {
  const el = document.createElement("playaos-dues") as HTMLElement & { render: (c: OrgConfig) => void };
  el.setAttribute("camp-key", campKey);
  el.render(config);
  return el;
}

describe("<playaos-dues>", () => {
  // The Givebutter loader is idempotent by src; remove it between tests so each
  // mount appends a fresh script (with its own error listener).
  afterEach(() => {
    document.head.querySelector('script[src*="givebutter"]')?.remove();
    vi.mocked(getMyDuesStatus).mockReset();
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

  describe("dues status section", () => {
    const withWidget = baseConfig({ dues: { widgets: [{ tierKey: "default", widgetId: "abc123", label: null }] } });

    it("renders a sign-in button when widgets are configured", () => {
      const el = renderDues(withWidget);
      const btn = el.shadowRoot?.querySelector("[data-testid='dues-status-signin']");
      expect(btn).not.toBeNull();
    });

    it("does not render a sign-in button when dues feature is off", () => {
      const el = renderDues(baseConfig({ features: { dues: false, directory: true, apply: true } }));
      expect(el.shadowRoot?.querySelector("[data-testid='dues-status-signin']")).toBeNull();
    });

    it("shows Paid text and hides widget group when paymentStatus is paid", async () => {
      vi.mocked(getMyDuesStatus).mockResolvedValueOnce({
        paymentStatus: "paid",
        year: 2026,
        amountOwed: "100.00",
        amountPaid: "100.00",
        balance: "0.00",
      });
      const el = renderDuesWithKey("camp-1", withWidget);
      const btn = el.shadowRoot?.querySelector<HTMLButtonElement>("[data-testid='dues-status-signin']");
      expect(btn).not.toBeNull();
      btn?.click();
      await vi.waitFor(() => {
        expect(el.shadowRoot?.querySelector("[data-testid='dues-status-result']")?.textContent).toContain("Paid");
      });
      expect(el.shadowRoot?.querySelector("[data-testid='dues-widget-group']")?.hasAttribute("hidden")).toBe(true);
    });

    it("shows an amount owed for unpaid and leaves the widget visible", async () => {
      vi.mocked(getMyDuesStatus).mockResolvedValueOnce({
        paymentStatus: "unpaid",
        year: 2026,
        amountOwed: "80.00",
        amountPaid: "0.00",
        balance: "80.00",
      });
      const el = renderDuesWithKey("camp-1", withWidget);
      el.shadowRoot?.querySelector<HTMLButtonElement>("[data-testid='dues-status-signin']")?.click();
      await vi.waitFor(() => {
        expect(el.shadowRoot?.querySelector("[data-testid='dues-status-result']")?.textContent).toContain("80.00");
      });
      expect(el.shadowRoot?.querySelector("[data-testid='dues-widget-group']")?.hasAttribute("hidden")).toBe(false);
    });

    it("re-enables the button on error and does not hide the widget group", async () => {
      vi.mocked(getMyDuesStatus).mockRejectedValueOnce(new Error("network error"));
      const el = renderDuesWithKey("camp-1", withWidget);
      const btn = el.shadowRoot?.querySelector<HTMLButtonElement>("[data-testid='dues-status-signin']");
      expect(btn).not.toBeNull();
      btn?.click();
      await vi.waitFor(() => {
        expect(el.shadowRoot?.querySelector("[data-testid='dues-status-result']")?.textContent).toContain("Couldn't");
      });
      expect(btn?.disabled).toBe(false);
      expect(el.shadowRoot?.querySelector("[data-testid='dues-widget-group']")?.hasAttribute("hidden")).toBe(false);
    });
  });
});

// Render <playaos-directory> with camp-key set so the click handler has a campKey.
function renderDirectoryWithKey(campKey: string, config: OrgConfig): HTMLElement {
  const el = document.createElement("playaos-directory") as HTMLElement & { render: (c: OrgConfig) => void };
  el.setAttribute("camp-key", campKey);
  el.render(config);
  return el;
}

const configWithDirectory = baseConfig();
const configDirectoryOff = baseConfig({ features: { dues: true, directory: false, apply: true } });

describe("<playaos-directory>", () => {
  afterEach(() => {
    vi.mocked(getDirectory).mockReset();
  });

  it("is registered as a custom element", () => {
    expect(customElements.get("playaos-directory")).toBeDefined();
  });

  it("shows a sign-in button when directory feature is on", () => {
    const el = renderDirectoryWithKey("camp-1", configWithDirectory);
    const btn = el.shadowRoot?.querySelector("[data-testid='directory-signin']");
    expect(btn).not.toBeNull();
    expect(btn?.textContent).toBe("Sign in to view the directory");
  });

  it("shows the disabled message and no sign-in button when features.directory is off", () => {
    const el = renderDirectoryWithKey("camp-1", configDirectoryOff);
    expect(el.shadowRoot?.textContent).toContain("Feature is disabled");
    expect(el.shadowRoot?.querySelector("[data-testid='directory-signin']")).toBeNull();
  });

  it("renders N member cards after clicking the sign-in button", async () => {
    vi.mocked(getDirectory).mockResolvedValueOnce([
      { displayName: "Ada X.", photoUrl: null, homeCity: "SF", role: "member", adminTitle: null, is747: true },
      {
        displayName: "Bo Y.",
        photoUrl: "https://cdn/b.jpg",
        homeCity: null,
        role: "admin",
        adminTitle: "Lead",
        is747: false,
      },
    ]);
    const el = renderDirectoryWithKey("camp-1", configWithDirectory);
    const btn = el.shadowRoot?.querySelector<HTMLButtonElement>("[data-testid='directory-signin']");
    expect(btn).not.toBeNull();
    const list = el.shadowRoot?.querySelector("[data-testid='directory-list']");
    expect(list).not.toBeNull();
    btn?.click();
    await vi.waitFor(() => {
      expect(list?.querySelectorAll("[data-testid='directory-card']").length).toBe(2);
    });
    expect(list?.textContent).toContain("Ada X.");
    expect(list?.textContent).toContain("Bo Y.");
    const cards = list?.querySelectorAll("[data-testid='directory-card']");
    // Ada (no photo) → initials placeholder, no <img>
    expect(cards?.[0].querySelector("img")).toBeNull();
    // Bo (photo) → <img> with the src
    expect(cards?.[1].querySelector("img")?.getAttribute("src")).toBe("https://cdn/b.jpg");
    // 747 badge rendered for first card only
    expect(cards?.[0].textContent).toContain("747");
    expect(cards?.[1].textContent).not.toContain("747");
  });

  it("shows 'No members to show.' when the list is empty", async () => {
    vi.mocked(getDirectory).mockResolvedValueOnce([]);
    const el = renderDirectoryWithKey("camp-1", configWithDirectory);
    const btn = el.shadowRoot?.querySelector<HTMLButtonElement>("[data-testid='directory-signin']");
    const list = el.shadowRoot?.querySelector("[data-testid='directory-list']");
    expect(list).not.toBeNull();
    btn?.click();
    await vi.waitFor(() => {
      expect(list?.textContent).toContain("No members to show.");
    });
    // sign-in button should be hidden
    expect(el.shadowRoot?.querySelector<HTMLButtonElement>("[data-testid='directory-signin']")?.hidden).toBe(true);
  });

  it("re-enables the button and shows an error message on failure", async () => {
    vi.mocked(getDirectory).mockRejectedValueOnce(new Error("network error"));
    const el = renderDirectoryWithKey("camp-1", configWithDirectory);
    const btn = el.shadowRoot?.querySelector<HTMLButtonElement>("[data-testid='directory-signin']");
    expect(btn).not.toBeNull();
    // Capture the list element before the click — the catch handler mutates it in-place
    // via a direct closure reference. Using querySelector inside waitFor can race with
    // shadow DOM re-renders in jsdom, producing a confusing undefined.toContain error.
    const list = el.shadowRoot?.querySelector("[data-testid='directory-list']");
    expect(list).not.toBeNull();
    btn?.click();
    await vi.waitFor(() => {
      expect(list?.textContent).toContain("Couldn't");
    });
    expect(btn?.disabled).toBe(false);
  });
});
