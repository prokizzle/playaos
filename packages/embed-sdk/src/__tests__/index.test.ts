// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import type { OrgConfig } from "../config";

vi.mock("../dues-status", () => ({ getMyDuesStatus: vi.fn() }));
vi.mock("../directory", async (importOriginal) => ({
  // The real 409 EVENT_REQUIRED check; only the requests are mocked.
  isEventRequiredError: (await importOriginal<typeof import("../directory")>()).isEventRequiredError,
  getDirectory: vi.fn(),
  getMemberDetail: vi.fn(),
}));
vi.mock("../applications", () => ({ submitApplication: vi.fn() }));

import { submitApplication } from "../applications";
import type { DirectoryMember } from "../directory";
import { getDirectory, getMemberDetail } from "../directory";
import { getMyDuesStatus } from "../dues-status";

// Importing the entry point self-registers the custom elements (side effect).
import "../index";

function baseConfig(over: Partial<OrgConfig> = {}): OrgConfig {
  const { dues, ...rest } = over;
  return {
    org: { name: "Test Camp", slug: "test-camp" },
    stripe: { publishableKey: null },
    theme: { primaryColor: null, fontFamily: null },
    features: { dues: true, directory: true, apply: true },
    dues: { accountId: "acct-test", widgets: [], ...dues },
    ...rest,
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
    const el = renderDues(
      baseConfig({
        dues: { accountId: "acct-test", widgets: [{ tierKey: "default", widgetId: "abc123", label: null }] },
      }),
    );
    const gb = el.shadowRoot?.querySelector("givebutter-widget");
    expect(gb).not.toBeNull();
    expect(gb?.getAttribute("id")).toBe("abc123");
    expect(el.shadowRoot?.querySelector("[role='group']")).toBeNull();
  });

  it("loads the configured Givebutter account", () => {
    const el = renderDues(
      baseConfig({
        dues: { accountId: "acct-camp", widgets: [{ tierKey: "default", widgetId: "abc123", label: null }] },
      }),
    );
    expect(el.shadowRoot?.querySelector("givebutter-widget")).not.toBeNull();
    const script = document.head.querySelector<HTMLScriptElement>("script[data-playaos-givebutter]");
    expect(script?.src).toContain("acct=acct-camp");
  });

  it("shows a setup message when the Givebutter account is missing", () => {
    const el = renderDues(
      baseConfig({ dues: { accountId: null, widgets: [{ tierKey: "default", widgetId: "abc123", label: null }] } }),
    );
    expect(el.shadowRoot?.textContent).toContain("not configured for this camp");
    expect(document.head.querySelector("script[data-playaos-givebutter]")).toBeNull();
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
    vi.mocked(getMemberDetail).mockReset();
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
      {
        id: "m1",
        displayName: "Ada X.",
        photoUrl: null,
        homeCity: "SF",
        role: "member",
        adminTitle: null,
        is747: true,
      },
      {
        id: "m2",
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
    // sign-in button should be hidden — assert on the captured ref to avoid a
    // shadow-DOM re-query race after waitFor.
    expect(btn?.hidden).toBe(true);
  });

  it("hides the search + attending controls until sign-in, then reveals them", async () => {
    vi.mocked(getDirectory).mockResolvedValue([]);
    const el = renderDirectoryWithKey("camp-1", configWithDirectory);
    const controls = el.shadowRoot?.querySelector<HTMLElement>("[data-testid='directory-controls']");
    expect(controls).not.toBeNull();
    expect(controls?.hidden).toBe(true);
    el.shadowRoot?.querySelector<HTMLButtonElement>("[data-testid='directory-signin']")?.click();
    await vi.waitFor(() => expect(controls?.hidden).toBe(false));
  });

  it("re-fetches with attending=true when the attending checkbox is toggled", async () => {
    vi.mocked(getDirectory).mockResolvedValue([]);
    const el = renderDirectoryWithKey("camp-1", configWithDirectory);
    el.shadowRoot?.querySelector<HTMLButtonElement>("[data-testid='directory-signin']")?.click();
    const checkbox = el.shadowRoot?.querySelector<HTMLInputElement>("[data-testid='directory-attending']");
    await vi.waitFor(() => expect(checkbox).not.toBeNull());
    if (!checkbox) throw new Error("attending checkbox missing");
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event("change"));
    await vi.waitFor(() => {
      expect(getDirectory).toHaveBeenCalledWith("camp-1", { search: "", attending: true });
    });
  });

  it("re-fetches with the search term (debounced) when typing", async () => {
    vi.mocked(getDirectory).mockResolvedValue([]);
    const el = renderDirectoryWithKey("camp-1", configWithDirectory);
    el.shadowRoot?.querySelector<HTMLButtonElement>("[data-testid='directory-signin']")?.click();
    const search = el.shadowRoot?.querySelector<HTMLInputElement>("[data-testid='directory-search']");
    await vi.waitFor(() => expect(search).not.toBeNull());
    if (!search) throw new Error("search input missing");
    search.value = "ada";
    search.dispatchEvent(new Event("input"));
    await vi.waitFor(() => {
      expect(getDirectory).toHaveBeenCalledWith("camp-1", { search: "ada", attending: false });
    });
  });

  it("does not let a stale filter response overwrite a newer one", async () => {
    const fresh = [
      {
        id: "m-fresh",
        displayName: "Fresh F.",
        photoUrl: null,
        homeCity: null,
        role: "member",
        adminTitle: null,
        is747: false,
      },
    ];
    const stale = [
      {
        id: "m-stale",
        displayName: "Stale S.",
        photoUrl: null,
        homeCity: null,
        role: "member",
        adminTitle: null,
        is747: false,
      },
    ];
    let resolveStale: ((v: DirectoryMember[]) => void) | undefined;
    vi.mocked(getDirectory)
      .mockResolvedValueOnce([]) // sign-in load
      .mockImplementationOnce(() => new Promise<DirectoryMember[]>((r) => (resolveStale = r))) // filter load #1 (stale, pending)
      .mockResolvedValueOnce(fresh); // filter load #2 (fresh)

    const el = renderDirectoryWithKey("camp-1", configWithDirectory);
    el.shadowRoot?.querySelector<HTMLButtonElement>("[data-testid='directory-signin']")?.click();
    const checkbox = el.shadowRoot?.querySelector<HTMLInputElement>("[data-testid='directory-attending']");
    await vi.waitFor(() => expect(checkbox).not.toBeNull());
    if (!checkbox) throw new Error("attending checkbox missing");

    // Fire two filter loads back to back; #1 stays pending, #2 resolves fresh.
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event("change"));
    checkbox.checked = false;
    checkbox.dispatchEvent(new Event("change"));

    const list = el.shadowRoot?.querySelector("[data-testid='directory-list']");
    await vi.waitFor(() => expect(list?.textContent).toContain("Fresh F."));

    // The stale response now resolves last — it must be ignored.
    resolveStale?.(stale);
    await new Promise((r) => setTimeout(r, 0));
    expect(list?.textContent).toContain("Fresh F.");
    expect(list?.textContent).not.toContain("Stale S.");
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

  it("opens a member's detail view on card click and returns via Back", async () => {
    vi.mocked(getDirectory).mockResolvedValue([
      {
        id: "m1",
        displayName: "Ada X.",
        photoUrl: null,
        homeCity: "SF",
        role: "member",
        adminTitle: null,
        is747: false,
      },
    ]);
    vi.mocked(getMemberDetail).mockResolvedValue({
      id: "m1",
      displayName: "Ada X.",
      photoUrl: null,
      homeCity: "SF",
      role: "member",
      adminTitle: null,
      is747: false,
      bio: "hello there",
      socialMedia: { instagram: "ada" },
      arrivalDate: "2026-08-25",
      departureDate: null,
      yearsAttended: [2026],
    });
    const el = renderDirectoryWithKey("camp-1", configWithDirectory);
    el.shadowRoot?.querySelector<HTMLButtonElement>("[data-testid='directory-signin']")?.click();
    const list = el.shadowRoot?.querySelector<HTMLElement>("[data-testid='directory-list']");
    await vi.waitFor(() => expect(list?.querySelector("[data-testid='directory-card']")).not.toBeNull());

    list?.querySelector<HTMLElement>("[data-testid='directory-card']")?.click();
    const detail = el.shadowRoot?.querySelector<HTMLElement>("[data-testid='directory-detail']");
    await vi.waitFor(() => {
      expect(detail?.hidden).toBe(false);
      expect(detail?.querySelector("[data-testid='directory-detail-bio']")?.textContent).toBe("hello there");
    });
    expect(vi.mocked(getMemberDetail)).toHaveBeenCalledWith("camp-1", "m1", {});
    expect(detail?.querySelector("[data-testid='directory-detail-socials']")).not.toBeNull();
    expect(list?.hidden).toBe(true);

    detail?.querySelector<HTMLButtonElement>("[data-testid='directory-detail-back']")?.click();
    expect(detail?.hidden).toBe(true);
    expect(list?.hidden).toBe(false);
  });

  it("omits socials in the detail view when the member hides them", async () => {
    vi.mocked(getDirectory).mockResolvedValue([
      {
        id: "m1",
        displayName: "Bo Y.",
        photoUrl: null,
        homeCity: null,
        role: "member",
        adminTitle: null,
        is747: false,
      },
    ]);
    vi.mocked(getMemberDetail).mockResolvedValue({
      id: "m1",
      displayName: "Bo Y.",
      photoUrl: null,
      homeCity: null,
      role: "member",
      adminTitle: null,
      is747: false,
      bio: null,
      socialMedia: null,
      arrivalDate: null,
      departureDate: null,
      yearsAttended: [],
    });
    const el = renderDirectoryWithKey("camp-1", configWithDirectory);
    el.shadowRoot?.querySelector<HTMLButtonElement>("[data-testid='directory-signin']")?.click();
    const list = el.shadowRoot?.querySelector<HTMLElement>("[data-testid='directory-list']");
    await vi.waitFor(() => expect(list?.querySelector("[data-testid='directory-card']")).not.toBeNull());

    list?.querySelector<HTMLElement>("[data-testid='directory-card']")?.click();
    const detail = el.shadowRoot?.querySelector<HTMLElement>("[data-testid='directory-detail']");
    await vi.waitFor(() => expect(detail?.querySelector("[data-testid='directory-detail-name']")).not.toBeNull());
    expect(detail?.querySelector("[data-testid='directory-detail-socials']")).toBeNull();
  });
});

describe("<playaos-directory> event scope (playa-0i3qp.11.73)", () => {
  const EVENT_ID = "33333333-3333-4333-8333-333333333333";
  const member = {
    id: "m1",
    displayName: "Ada X.",
    photoUrl: null,
    homeCity: null,
    role: "member",
    adminTitle: null,
    is747: false,
  };
  const eventRequired = Object.assign(new Error("directory request failed: 409"), {
    status: 409,
    code: "EVENT_REQUIRED",
  });

  afterEach(() => {
    vi.mocked(getDirectory).mockReset();
    vi.mocked(getMemberDetail).mockReset();
  });

  function scopedDirectory(attrs: Record<string, string>): HTMLElement {
    const el = document.createElement("playaos-directory") as HTMLElement & { render: (c: OrgConfig) => void };
    el.setAttribute("camp-key", "camp-1");
    for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
    el.render(configWithDirectory);
    return el;
  }
  const q = <T extends Element>(el: HTMLElement, testId: string) =>
    el.shadowRoot?.querySelector<T>(`[data-testid='${testId}']`) ?? null;

  it("observes event-id and year", () => {
    const ctor = customElements.get("playaos-directory") as unknown as { observedAttributes: readonly string[] };
    expect(ctor.observedAttributes).toEqual(expect.arrayContaining(["camp-key", "event-id", "year"]));
  });

  it("sends event-id and year on the initial load, the filters and the member detail", async () => {
    vi.mocked(getDirectory).mockResolvedValue([member]);
    vi.mocked(getMemberDetail).mockResolvedValue({
      ...member,
      bio: null,
      socialMedia: null,
      arrivalDate: null,
      departureDate: null,
      yearsAttended: [],
    });
    const el = scopedDirectory({ "event-id": EVENT_ID, year: "2031" });
    const scope = { eventId: EVENT_ID, year: 2031 };

    q<HTMLButtonElement>(el, "directory-signin")?.click();
    await vi.waitFor(() => expect(getDirectory).toHaveBeenCalledWith("camp-1", scope));

    const checkbox = q<HTMLInputElement>(el, "directory-attending");
    if (!checkbox) throw new Error("attending checkbox missing");
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event("change"));
    await vi.waitFor(() =>
      expect(getDirectory).toHaveBeenLastCalledWith("camp-1", { ...scope, search: "", attending: true }),
    );

    await vi.waitFor(() => expect(q(el, "directory-card")).not.toBeNull());
    q<HTMLElement>(el, "directory-card")?.click();
    await vi.waitFor(() => expect(getMemberDetail).toHaveBeenCalledWith("camp-1", "m1", scope));
  });

  it("ignores a year attribute that is not a four-digit year", async () => {
    vi.mocked(getDirectory).mockResolvedValue([]);
    const el = scopedDirectory({ year: "soon" });
    q<HTMLButtonElement>(el, "directory-signin")?.click();
    await vi.waitFor(() => expect(getDirectory).toHaveBeenCalled());
    expect(vi.mocked(getDirectory).mock.calls[0]?.[1]).toEqual({ eventId: undefined, year: undefined });
  });

  it("shows the event-id fix, not a retry button, on 409 EVENT_REQUIRED", async () => {
    vi.mocked(getDirectory).mockRejectedValue(eventRequired);
    const el = scopedDirectory({});
    const btn = q<HTMLButtonElement>(el, "directory-signin");
    const list = q<HTMLElement>(el, "directory-list");

    btn?.click();

    await vi.waitFor(() => expect(list?.textContent).toContain("set the event-id attribute"));
    expect(btn?.hidden).toBe(true);
    expect(list?.textContent).not.toContain("try again");
    expect(q<HTMLElement>(el, "directory-controls")?.hidden).toBe(true);
  });

  it("keeps the retry message for other failures", async () => {
    vi.mocked(getDirectory).mockRejectedValue(Object.assign(new Error("x"), { status: 500, code: null }));
    const el = scopedDirectory({});
    const btn = q<HTMLButtonElement>(el, "directory-signin");
    btn?.click();
    await vi.waitFor(() => expect(q(el, "directory-list")?.textContent).toContain("please try again"));
    expect(btn?.hidden).toBe(false);
  });

  it("re-fetches with the new event once the embedder sets event-id", async () => {
    vi.mocked(getDirectory).mockRejectedValueOnce(eventRequired).mockResolvedValue([member]);
    const el = scopedDirectory({});
    q<HTMLButtonElement>(el, "directory-signin")?.click();
    await vi.waitFor(() => expect(q(el, "directory-list")?.textContent).toContain("event-id"));

    el.setAttribute("event-id", EVENT_ID);

    await vi.waitFor(() =>
      expect(getDirectory).toHaveBeenLastCalledWith("camp-1", { eventId: EVENT_ID, search: "", attending: false }),
    );
    await vi.waitFor(() => expect(q(el, "directory-card")).not.toBeNull());
    expect(q<HTMLElement>(el, "directory-controls")?.hidden).toBe(false);
  });

  it("restarts a pending sign-in load when event-id changes and drops the stale result", async () => {
    let rejectStale: ((err: unknown) => void) | undefined;
    vi.mocked(getDirectory)
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectStale = reject;
          }),
      )
      .mockResolvedValue([member]);
    const el = scopedDirectory({});
    q<HTMLButtonElement>(el, "directory-signin")?.click();
    await vi.waitFor(() => expect(getDirectory).toHaveBeenCalledTimes(1));

    el.setAttribute("event-id", EVENT_ID);

    await vi.waitFor(() => expect(getDirectory).toHaveBeenLastCalledWith("camp-1", { eventId: EVENT_ID }));
    await vi.waitFor(() => expect(q(el, "directory-card")).not.toBeNull());
    // The superseded no-event load now fails with EVENT_REQUIRED; it must not render.
    rejectStale?.(eventRequired);
    await Promise.resolve();
    await Promise.resolve();
    expect(q(el, "directory-card")).not.toBeNull();
    expect(q(el, "directory-list")?.textContent).not.toContain("event-id");
    expect(q<HTMLElement>(el, "directory-controls")?.hidden).toBe(false);
    expect(q<HTMLButtonElement>(el, "directory-signin")?.hidden).toBe(true);
  });

  it("ignores an event-id change before the member signs in", () => {
    const el = scopedDirectory({});
    el.setAttribute("event-id", EVENT_ID);
    expect(getDirectory).not.toHaveBeenCalled();
  });

  it("offers a retry when a reload after EVENT_REQUIRED fails, and restores the controls on success", async () => {
    vi.mocked(getDirectory)
      .mockRejectedValueOnce(eventRequired)
      .mockRejectedValueOnce(Object.assign(new Error("x"), { status: 503, code: null }))
      .mockResolvedValue([member]);
    const el = scopedDirectory({});
    q<HTMLButtonElement>(el, "directory-signin")?.click();
    await vi.waitFor(() => expect(q(el, "directory-list")?.textContent).toContain("event-id"));

    el.setAttribute("event-id", EVENT_ID);

    await vi.waitFor(() => expect(q(el, "directory-retry")).not.toBeNull());
    expect(q(el, "directory-list")?.textContent).toContain("please try again");
    q<HTMLButtonElement>(el, "directory-retry")?.click();

    await vi.waitFor(() => expect(q(el, "directory-card")).not.toBeNull());
    expect(getDirectory).toHaveBeenLastCalledWith("camp-1", { eventId: EVENT_ID, search: "", attending: false });
    expect(q<HTMLElement>(el, "directory-controls")?.hidden).toBe(false);
    expect(q(el, "directory-retry")).toBeNull();
  });

  it("offers a retry that keeps scope and filters when a scope change from the open detail fails", async () => {
    vi.mocked(getDirectory).mockResolvedValueOnce([member]).mockResolvedValueOnce([member]);
    // A detail that never resolves keeps the detail view open.
    vi.mocked(getMemberDetail).mockReturnValue(new Promise(() => undefined));
    const el = scopedDirectory({});
    q<HTMLButtonElement>(el, "directory-signin")?.click();
    await vi.waitFor(() => expect(q(el, "directory-card")).not.toBeNull());
    const checkbox = q<HTMLInputElement>(el, "directory-attending");
    if (!checkbox) throw new Error("attending checkbox missing");
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event("change"));
    await vi.waitFor(() => expect(getDirectory).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(q(el, "directory-card")).not.toBeNull());
    q<HTMLElement>(el, "directory-card")?.click();
    expect(q<HTMLElement>(el, "directory-detail")?.hidden).toBe(false);

    vi.mocked(getDirectory).mockRejectedValueOnce(Object.assign(new Error("x"), { status: 500, code: null }));
    el.setAttribute("event-id", EVENT_ID);

    await vi.waitFor(() => expect(q(el, "directory-retry")).not.toBeNull());
    expect(q<HTMLElement>(el, "directory-detail")?.hidden).toBe(true);
    expect(q<HTMLElement>(el, "directory-list")?.hidden).toBe(false);

    vi.mocked(getDirectory).mockResolvedValueOnce([member]);
    q<HTMLButtonElement>(el, "directory-retry")?.click();
    await vi.waitFor(() =>
      expect(getDirectory).toHaveBeenLastCalledWith("camp-1", { eventId: EVENT_ID, search: "", attending: true }),
    );
    await vi.waitFor(() => expect(q(el, "directory-card")).not.toBeNull());
  });
});

describe("<playaos-apply>", () => {
  const configApplyOff = baseConfig({ features: { dues: true, directory: true, apply: false } });

  function renderApplyWithKey(campKey: string, config: OrgConfig): HTMLElement {
    const el = document.createElement("playaos-apply") as HTMLElement & { render: (c: OrgConfig) => void };
    el.setAttribute("camp-key", campKey);
    el.render(config);
    return el;
  }

  function getRequiredInput(el: HTMLElement, testId: string): HTMLInputElement {
    const input = el.shadowRoot?.querySelector<HTMLInputElement>(`[data-testid='${testId}']`);
    if (!input) throw new Error(`Missing input: ${testId}`);
    return input;
  }

  function fillCoreFields(el: HTMLElement): void {
    getRequiredInput(el, "apply-first-name").value = "Ada";
    getRequiredInput(el, "apply-last-name").value = "Lovelace";
    getRequiredInput(el, "apply-email").value = "ada@example.com";
  }

  afterEach(() => {
    vi.mocked(submitApplication).mockReset();
  });

  it("is registered as a custom element", () => {
    expect(customElements.get("playaos-apply")).toBeDefined();
  });

  it("shows a disabled message and no form when apply is off", () => {
    const el = renderApplyWithKey("camp-1", configApplyOff);
    expect(el.shadowRoot?.textContent).toContain("Feature is disabled");
    expect(el.shadowRoot?.querySelector("[data-testid='apply-form']")).toBeNull();
  });

  it("renders the form and submit button when apply is on", () => {
    const el = renderApplyWithKey("camp-1", baseConfig());
    expect(el.shadowRoot?.querySelector("[data-testid='apply-form']")).not.toBeNull();
    expect(el.shadowRoot?.querySelector("[data-testid='apply-submit']")).not.toBeNull();
    expect(el.shadowRoot?.querySelector("[data-testid='apply-first-name']")).not.toBeNull();
  });

  it("validates required fields before calling the API", async () => {
    const el = renderApplyWithKey("camp-1", baseConfig());
    el.shadowRoot?.querySelector<HTMLButtonElement>("[data-testid='apply-submit']")?.click();
    await vi.waitFor(() => {
      expect(el.shadowRoot?.querySelector("[data-testid='apply-result']")?.textContent).toContain("Please fill in");
    });
    expect(submitApplication).not.toHaveBeenCalled();
  });

  it("submits the core fields and shows a confirmation on success", async () => {
    vi.mocked(submitApplication).mockResolvedValueOnce({ applicationId: "app-1", status: "pending" });
    const el = renderApplyWithKey("camp-1", baseConfig());
    fillCoreFields(el);
    // Capture refs before the click to avoid a shadow-DOM re-query race after waitFor.
    const form = el.shadowRoot?.querySelector<HTMLFormElement>("[data-testid='apply-form']");
    const result = el.shadowRoot?.querySelector("[data-testid='apply-result']");
    el.shadowRoot?.querySelector<HTMLButtonElement>("[data-testid='apply-submit']")?.click();
    await vi.waitFor(() => {
      expect(result?.textContent).toContain("submitted");
    });
    expect(submitApplication).toHaveBeenCalledWith("camp-1", {
      first_name: "Ada",
      last_name: "Lovelace",
      email: "ada@example.com",
      submission_id: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/),
    });
    expect(form?.hidden).toBe(true);
  });

  it("asks for a retry and re-enables the button on 409", async () => {
    vi.mocked(submitApplication).mockRejectedValueOnce(Object.assign(new Error("dup"), { status: 409 }));
    const el = renderApplyWithKey("camp-1", baseConfig());
    fillCoreFields(el);
    const result = el.shadowRoot?.querySelector("[data-testid='apply-result']");
    const btn = el.shadowRoot?.querySelector<HTMLButtonElement>("[data-testid='apply-submit']");
    btn?.click();
    await vi.waitFor(() => {
      expect(result?.textContent).toContain("refresh and try again");
    });
    expect(btn?.disabled).toBe(false);
  });

  it("retries with the same submission_id, and a new form gets a new one (playa-0i3qp.11.76)", async () => {
    vi.mocked(submitApplication)
      .mockRejectedValueOnce(Object.assign(new Error("conflict"), { status: 409 }))
      .mockResolvedValueOnce({ applicationId: "app-1", status: "pending" });
    const el = renderApplyWithKey("camp-1", baseConfig());
    fillCoreFields(el);
    const btn = el.shadowRoot?.querySelector<HTMLButtonElement>("[data-testid='apply-submit']");
    btn?.click();
    await vi.waitFor(() => expect(btn?.disabled).toBe(false));
    btn?.click();
    await vi.waitFor(() => expect(submitApplication).toHaveBeenCalledTimes(2));

    const [first, second] = vi.mocked(submitApplication).mock.calls.map(([, input]) => input.submission_id);
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(second).toBe(first);

    vi.mocked(submitApplication).mockResolvedValueOnce({ applicationId: "app-2", status: "pending" });
    const other = renderApplyWithKey("camp-1", baseConfig());
    fillCoreFields(other);
    other.shadowRoot?.querySelector<HTMLButtonElement>("[data-testid='apply-submit']")?.click();
    await vi.waitFor(() => expect(submitApplication).toHaveBeenCalledTimes(3));
    expect(vi.mocked(submitApplication).mock.calls[2]?.[1].submission_id).not.toBe(first);
  });

  it("sends a new submission_id when the answers change after a failed attempt (playa-0i3qp.11.76)", async () => {
    // Reusing a key with different answers is a 409 submission_conflict, so an edit needs a new key.
    vi.mocked(submitApplication)
      .mockRejectedValueOnce(Object.assign(new Error("bad"), { status: 400 }))
      .mockRejectedValueOnce(Object.assign(new Error("down"), { status: 503 }))
      .mockResolvedValueOnce({ applicationId: "app-1", status: "pending" });
    const el = renderApplyWithKey("camp-1", baseConfig());
    fillCoreFields(el);
    const btn = el.shadowRoot?.querySelector<HTMLButtonElement>("[data-testid='apply-submit']");
    btn?.click();
    await vi.waitFor(() => expect(btn?.disabled).toBe(false));

    getRequiredInput(el, "apply-email").value = "ada.lovelace@example.com";
    btn?.click();
    await vi.waitFor(() => expect(submitApplication).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(btn?.disabled).toBe(false));
    btn?.click();
    await vi.waitFor(() => expect(submitApplication).toHaveBeenCalledTimes(3));

    const [first, edited, retried] = vi.mocked(submitApplication).mock.calls.map(([, input]) => input.submission_id);
    expect(edited).not.toBe(first);
    expect(retried).toBe(edited);
  });

  it("shows a validation message and re-enables the button on 400", async () => {
    vi.mocked(submitApplication).mockRejectedValueOnce(Object.assign(new Error("bad"), { status: 400 }));
    const el = renderApplyWithKey("camp-1", baseConfig());
    fillCoreFields(el);
    const result = el.shadowRoot?.querySelector("[data-testid='apply-result']");
    const btn = el.shadowRoot?.querySelector<HTMLButtonElement>("[data-testid='apply-submit']");
    btn?.click();
    await vi.waitFor(() => {
      expect(result?.textContent).toContain("check your details");
    });
    expect(btn?.disabled).toBe(false);
  });

  it("shows a configuration error (not a user error) when camp-key is missing", async () => {
    const el = document.createElement("playaos-apply") as HTMLElement & { render: (c: OrgConfig) => void };
    el.render(baseConfig()); // no camp-key attribute set
    getRequiredInput(el, "apply-first-name").value = "Ada";
    getRequiredInput(el, "apply-last-name").value = "Lovelace";
    getRequiredInput(el, "apply-email").value = "ada@example.com";
    const result = el.shadowRoot?.querySelector("[data-testid='apply-result']");
    el.shadowRoot?.querySelector<HTMLButtonElement>("[data-testid='apply-submit']")?.click();
    await vi.waitFor(() => {
      expect(result?.textContent).toContain("configured correctly");
    });
    expect(submitApplication).not.toHaveBeenCalled();
  });

  it("submits on native form submit (Enter key)", async () => {
    vi.mocked(submitApplication).mockResolvedValueOnce({ applicationId: "app-3", status: "pending" });
    const el = renderApplyWithKey("camp-1", baseConfig());
    fillCoreFields(el);
    const form = el.shadowRoot?.querySelector<HTMLFormElement>("[data-testid='apply-form']");
    form?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() => {
      expect(submitApplication).toHaveBeenCalledTimes(1);
    });
  });

  it("sends the event-id attribute as event_id", async () => {
    vi.mocked(submitApplication).mockResolvedValueOnce({ applicationId: "app-3", status: "pending" });
    const el = document.createElement("playaos-apply") as HTMLElement & { render: (c: OrgConfig) => void };
    el.setAttribute("camp-key", "camp-1");
    el.setAttribute("event-id", " ev-1 ");
    el.render(baseConfig());
    fillCoreFields(el);
    el.shadowRoot?.querySelector<HTMLButtonElement>("[data-testid='apply-submit']")?.click();
    await vi.waitFor(() => {
      expect(submitApplication).toHaveBeenCalledTimes(1);
    });
    expect(submitApplication).toHaveBeenCalledWith("camp-1", expect.objectContaining({ event_id: "ev-1" }));
  });

  it("includes optional fields and referral-code when provided", async () => {
    vi.mocked(submitApplication).mockResolvedValueOnce({ applicationId: "app-2", status: "pending" });
    const el = document.createElement("playaos-apply") as HTMLElement & { render: (c: OrgConfig) => void };
    el.setAttribute("camp-key", "camp-1");
    el.setAttribute("referral-code", "FRIEND10");
    el.render(baseConfig());
    fillCoreFields(el);
    getRequiredInput(el, "apply-phone").value = "5551234567";
    el.shadowRoot?.querySelector<HTMLButtonElement>("[data-testid='apply-submit']")?.click();
    await vi.waitFor(() => {
      expect(submitApplication).toHaveBeenCalledTimes(1);
    });
    expect(submitApplication).toHaveBeenCalledWith("camp-1", {
      first_name: "Ada",
      last_name: "Lovelace",
      email: "ada@example.com",
      phone: "5551234567",
      referral_code: "FRIEND10",
      submission_id: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/),
    });
  });
});
