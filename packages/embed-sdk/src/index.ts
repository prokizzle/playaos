import type { OrgConfig } from "./config";
import { PlayaosElement } from "./playaos-element";

export { clearAuth, getAuthState, getToken, openAuthPopup, setToken } from "./auth";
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

class PlayaosDuesElement extends PlayaosElement {
  render(config: OrgConfig): void {
    const root = _widgetContainer("dues", config.theme.fontFamily);
    root.appendChild(_orgNameP("Dues widget for", config.org.name));
    if (!config.features.dues) root.appendChild(_disabledP());
    this.shadow.appendChild(root);
  }
}

class PlayaosDirectoryElement extends PlayaosElement {
  render(config: OrgConfig): void {
    const root = _widgetContainer("directory", config.theme.fontFamily);
    root.appendChild(_orgNameP("Directory widget for", config.org.name));
    if (!config.features.directory) root.appendChild(_disabledP());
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
