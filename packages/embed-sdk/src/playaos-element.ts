import { fetchConfig, type OrgConfig } from "./config";

/**
 * Base custom element for all PlayaOS embeddable widgets.
 *
 * Handles:
 * - Shadow DOM attachment (mode: open for tooling, not closed)
 * - camp-key attribute observation → config fetching
 * - Loading / error / ready state management
 * - Slot-based fallback content
 *
 * Subclasses implement `render(config)` to produce their UI.
 */
export abstract class PlayaosElement extends HTMLElement {
  /** Subclasses that observe more attributes extend this list and call `super.attributeChangedCallback`. */
  static readonly observedAttributes: readonly string[] = ["camp-key"];

  protected shadow: ShadowRoot;
  protected config: OrgConfig | null = null;
  protected loadError: string | null = null;
  protected isLoading = false;

  constructor() {
    super();
    this.shadow = this.attachShadow({ mode: "open" });
  }

  connectedCallback(): void {
    this._load();
  }

  attributeChangedCallback(name: string, oldValue: string | null, newValue: string | null): void {
    if (name === "camp-key" && newValue && newValue !== oldValue && this.isConnected) {
      this._load();
    }
  }

  private async _load(): Promise<void> {
    const campKey = this.getAttribute("camp-key");
    if (!campKey) {
      this.loadError = 'Missing "camp-key" attribute';
      this._updateView();
      return;
    }

    if (this.isLoading) return;

    this.isLoading = true;
    this.loadError = null;
    this._updateView();

    try {
      this.config = await fetchConfig(campKey);
    } catch (err) {
      this.loadError = err instanceof Error ? err.message : "Failed to load config";
    } finally {
      this.isLoading = false;
    }

    this._updateView();
  }

  /** Replace shadow content based on current state. */
  private _updateView(): void {
    // Preserve any <slot> elements the host declares
    const slots = Array.from(this.shadow.querySelectorAll("slot"));

    // Render
    if (this.loadError) {
      this.shadow.innerHTML = "";
      this._renderError(this.loadError);
    } else if (this.isLoading) {
      this.shadow.innerHTML = "";
      this._renderLoading();
    } else if (this.config) {
      this.shadow.innerHTML = "";
      this.render(this.config);

      // Restore slots so children in light DOM are projected
      for (const slot of slots) {
        this.shadow.appendChild(slot);
      }
    }
  }

  /** Override to customize loading UI */
  protected _renderLoading(): void {
    this.shadow.innerHTML = `<slot><span aria-busy="true">Loading...</span></slot>`;
  }

  /** Override to customize error UI. Safe from XSS: message is set via textContent. */
  protected _renderError(message: string): void {
    this.shadow.innerHTML = `<slot><span role="alert" style="color:red"></span></slot>`;
    const span = this.shadow.querySelector("span[role='alert']");
    if (span) span.textContent = message;
  }

  /** Subclass implements: render widget UI from org config */
  abstract render(config: OrgConfig): void;
}
