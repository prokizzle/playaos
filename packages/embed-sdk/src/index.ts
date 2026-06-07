import type { OrgConfig } from "./config";
import { PlayaosElement } from "./playaos-element";

// ── Placeholder elements (sub-class as features are built) ────────

class PlayaosDuesElement extends PlayaosElement {
  render(config: OrgConfig): void {
    this.shadow.innerHTML = `
      <div data-widget="dues" style="font-family:${config.theme.fontFamily ?? "system-ui, sans-serif"}">
        <p>Dues widget for <strong>${config.org.name}</strong></p>
        ${!config.features.dues ? "<p><em>Dues feature is disabled.</em></p>" : ""}
      </div>
    `;
  }
}

class PlayaosDirectoryElement extends PlayaosElement {
  render(config: OrgConfig): void {
    this.shadow.innerHTML = `
      <div data-widget="directory" style="font-family:${config.theme.fontFamily ?? "system-ui, sans-serif"}">
        <p>Directory widget for <strong>${config.org.name}</strong></p>
        ${!config.features.directory ? "<p><em>Directory feature is disabled.</em></p>" : ""}
      </div>
    `;
  }
}

class PlayaosApplyElement extends PlayaosElement {
  render(config: OrgConfig): void {
    this.shadow.innerHTML = `
      <div data-widget="apply" style="font-family:${config.theme.fontFamily ?? "system-ui, sans-serif"}">
        <p>Apply widget for <strong>${config.org.name}</strong></p>
        ${!config.features.apply ? "<p><em>Applications are closed.</em></p>" : ""}
      </div>
    `;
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
