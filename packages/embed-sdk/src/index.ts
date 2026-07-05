import type { DuesWidget, OrgConfig } from "./config";
import { getDirectory } from "./directory";
import { getMyDuesStatus } from "./dues-status";
import { PlayaosElement } from "./playaos-element";

export {
  clearAuth,
  ensureFreshToken,
  getAuthState,
  getToken,
  isExpired,
  isExpiring,
  openAuthPopup,
  refreshAuth,
  setToken,
} from "./auth";
export { fetchConfig } from "./config";
export { PlayaosElement };

// ── Placeholder elements (sub-class as features are built) ────────

// Helper: build a widget container with safe property setters to avoid
// innerHTML string interpolation of config values.
function _widgetContainer(widget: string, fontFamily: string | null): HTMLDivElement {
  const el = document.createElement("div");
  el.setAttribute("data-widget", widget);
  el.style.fontFamily = fontFamily ?? "system-ui, sans-serif";
  return el;
}

function _orgNameP(label: string, name: string): HTMLParagraphElement {
  const p = document.createElement("p");
  p.textContent = `${label} ${name}`;
  return p;
}

function _disabledP(): HTMLParagraphElement {
  const p = document.createElement("p");
  const em = document.createElement("em");
  em.textContent = "Feature is disabled.";
  p.appendChild(em);
  return p;
}

// Givebutter hosted-widget loader. The script registers the <givebutter-widget>
// custom element globally; once defined it upgrades any such element, including
// ones inside our shadow root. Loaded once, lazily, only when a widget mounts.
const GIVEBUTTER_SCRIPT_SRC = "https://widgets.givebutter.com/latest.umd.cjs?acct=1ITc0Ov3e6ILK2L5&p=other";
// Marker attribute for locating our injected script — a simple presence selector
// avoids escaping the query-param-laden src URL in querySelector.
const GIVEBUTTER_SCRIPT_MARKER = "data-playaos-givebutter";

function ensureGivebutterScript(onError: () => void): void {
  const existing = document.querySelector<HTMLScriptElement>(`script[${GIVEBUTTER_SCRIPT_MARKER}]`);
  if (existing) {
    if (existing.dataset.failed === "true") {
      // Already failed — surface immediately for this mount.
      onError();
    } else {
      // Multiple <playaos-dues> on one page share the single script, so every
      // mount registers its own error handler (no-op if the script loads fine).
      existing.addEventListener("error", onError, { once: true });
    }
    return;
  }
  const script = document.createElement("script");
  script.setAttribute(GIVEBUTTER_SCRIPT_MARKER, "");
  script.src = GIVEBUTTER_SCRIPT_SRC;
  script.async = true;
  script.addEventListener(
    "error",
    () => {
      script.dataset.failed = "true";
    },
    { once: true },
  );
  script.addEventListener("error", onError, { once: true });
  document.head.appendChild(script);
}

// Givebutter is commonly blocked by content blockers on third-party sites; show
// a recoverable message instead of a silently-empty widget (mirrors the portal).
function showWidgetLoadError(mount: HTMLElement): void {
  const p = document.createElement("p");
  p.setAttribute("role", "alert");
  p.textContent = "Payment widget failed to load. Try disabling content blockers and refreshing.";
  mount.replaceChildren(p);
}

// Givebutter widget ids are short alphanumeric slugs; strip anything else so the
// id is safe as an attribute (defense-in-depth — the config API already controls it).
function sanitizeWidgetId(id: string): string {
  return id.replace(/[^a-zA-Z0-9]/g, "");
}

function mountGivebutterWidget(mount: HTMLElement, widget: DuesWidget): void {
  const id = sanitizeWidgetId(widget.widgetId);
  if (!id) return;
  const el = document.createElement("givebutter-widget");
  el.setAttribute("id", id);
  el.style.display = "block";
  el.style.width = "100%";
  el.style.minHeight = "600px";
  mount.replaceChildren(el);
  ensureGivebutterScript(() => showWidgetLoadError(mount));
}

class PlayaosDuesElement extends PlayaosElement {
  render(config: OrgConfig): void {
    const root = _widgetContainer("dues", config.theme.fontFamily);

    if (!config.features.dues) {
      root.appendChild(_disabledP());
      this.shadow.appendChild(root);
      return;
    }

    const widgets = (config.dues?.widgets ?? []).filter((w) => sanitizeWidgetId(w.widgetId).length > 0);

    if (widgets.length === 0) {
      const p = document.createElement("p");
      p.textContent = `Dues payment isn't set up yet for ${config.org.name}.`;
      root.appendChild(p);
      this.shadow.appendChild(root);
      return;
    }

    // Wrap the Givebutter widget (and optional tier selector) in a group so it
    // can be hidden as a unit when the member's dues are confirmed paid.
    const widgetGroup = document.createElement("div");
    widgetGroup.setAttribute("data-testid", "dues-widget-group");

    const mount = document.createElement("div");
    mount.setAttribute("data-widget-mount", "");

    if (widgets.length === 1) {
      mountGivebutterWidget(mount, widgets[0]);
    } else {
      // Multiple tiers → let the member pick before loading the hosted widget.
      // A plain button group (role="group"), not a tabs pattern — these buttons
      // swap the mounted widget; they aren't tabs with panels/keyboard nav.
      const tierGroup = document.createElement("div");
      tierGroup.setAttribute("role", "group");
      tierGroup.setAttribute("aria-label", "Choose a dues tier");
      tierGroup.setAttribute("data-dues-tiers", "");
      for (const widget of widgets) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = widget.label ?? widget.tierKey;
        button.setAttribute("data-tier-key", widget.tierKey);
        button.addEventListener("click", () => {
          mountGivebutterWidget(mount, widget);
        });
        tierGroup.appendChild(button);
      }
      widgetGroup.appendChild(tierGroup);
    }

    widgetGroup.appendChild(mount);
    root.appendChild(widgetGroup);

    // Auth-gated dues status section — always rendered alongside the widget.
    // The Givebutter widget is anonymous (no login required); this section lets
    // signed-in members confirm their status and, when paid, hides the widget.
    const statusSection = document.createElement("div");
    statusSection.className = "playaos-dues-status";

    const signInBtn = document.createElement("button");
    signInBtn.type = "button";
    signInBtn.setAttribute("data-testid", "dues-status-signin");
    signInBtn.textContent = "Sign in to check your dues status";

    const result = document.createElement("div");
    result.setAttribute("data-testid", "dues-status-result");
    result.setAttribute("aria-live", "polite");

    // Capture campKey at render time from the element attribute.
    const campKey = this.getAttribute("camp-key") ?? "";

    signInBtn.addEventListener("click", async () => {
      if (!campKey) {
        result.textContent = "Couldn't load your status — please try again";
        return;
      }
      signInBtn.disabled = true;
      const prev = signInBtn.textContent;
      signInBtn.textContent = "Checking…";
      try {
        const s = await getMyDuesStatus(campKey);
        if (s.paymentStatus === "paid") {
          result.textContent = "Paid ✓";
          widgetGroup.setAttribute("hidden", "");
        } else if (s.paymentStatus === "partial") {
          result.textContent = `You've paid $${s.amountPaid ?? "0"} of $${s.amountOwed ?? "0"} — $${s.balance ?? "0"} remaining`;
        } else if (s.paymentStatus === "unpaid") {
          result.textContent = `You owe $${s.amountOwed ?? "0"}`;
        } else {
          result.textContent = "No dues on file for your account";
        }
        signInBtn.hidden = true;
      } catch {
        result.textContent = "Couldn't load your status — please try again";
        signInBtn.disabled = false;
        signInBtn.textContent = prev;
      }
    });

    statusSection.appendChild(signInBtn);
    statusSection.appendChild(result);
    root.appendChild(statusSection);

    this.shadow.appendChild(root);
  }
}

class PlayaosDirectoryElement extends PlayaosElement {
  render(config: OrgConfig): void {
    const root = _widgetContainer("directory", config.theme.fontFamily);

    if (!config.features.directory) {
      root.appendChild(_disabledP());
      this.shadow.appendChild(root);
      return;
    }

    const list = document.createElement("div");
    list.setAttribute("data-testid", "directory-list");
    list.setAttribute("aria-live", "polite");

    const signInBtn = document.createElement("button");
    signInBtn.type = "button";
    signInBtn.setAttribute("data-testid", "directory-signin");
    signInBtn.textContent = "Sign in to view the directory";

    const campKey = this.getAttribute("camp-key") ?? "";

    signInBtn.addEventListener("click", async () => {
      if (!campKey) {
        list.textContent = "Couldn't load the directory — please try again";
        return;
      }
      signInBtn.disabled = true;
      const prev = signInBtn.textContent;
      signInBtn.textContent = "Loading…";
      try {
        const members = await getDirectory(campKey);
        signInBtn.hidden = true;
        list.textContent = "";
        if (members.length === 0) {
          list.textContent = "No members to show.";
          return;
        }
        for (const m of members) {
          const card = document.createElement("div");
          card.setAttribute("data-testid", "directory-card");
          if (m.photoUrl) {
            const avatar = document.createElement("img");
            avatar.src = m.photoUrl;
            avatar.alt = "";
            card.appendChild(avatar);
          } else {
            const avatar = document.createElement("div");
            avatar.setAttribute("aria-hidden", "true");
            avatar.textContent = (m.displayName.trim()[0] ?? "?").toUpperCase();
            card.appendChild(avatar);
          }
          const name = document.createElement("div");
          name.textContent = m.displayName;
          const meta = document.createElement("div");
          meta.textContent = [m.adminTitle ?? m.role, m.homeCity].filter(Boolean).join(" · ");
          card.append(name, meta);
          if (m.is747) {
            const badge = document.createElement("span");
            badge.textContent = "747";
            card.appendChild(badge);
          }
          list.appendChild(card);
        }
      } catch {
        signInBtn.disabled = false;
        signInBtn.textContent = prev;
        list.textContent = "Couldn't load the directory — please try again";
      }
    });

    root.append(signInBtn, list);
    this.shadow.appendChild(root);
  }
}

class PlayaosApplyElement extends PlayaosElement {
  render(config: OrgConfig): void {
    const root = _widgetContainer("apply", config.theme.fontFamily);
    root.appendChild(_orgNameP("Apply widget for", config.org.name));
    if (!config.features.apply) root.appendChild(_disabledP());
    this.shadow.appendChild(root);
  }
}

// ── Registration (idempotent) ─────────────────────────────────────

const ELEMENTS: Array<[string, CustomElementConstructor]> = [
  ["playaos-dues", PlayaosDuesElement],
  ["playaos-directory", PlayaosDirectoryElement],
  ["playaos-apply", PlayaosApplyElement],
];

for (const [tag, ctor] of ELEMENTS) {
  if (!customElements.get(tag)) {
    customElements.define(tag, ctor);
  }
}
