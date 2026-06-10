// theme-change@3.x ships ESM without bundled type declarations.
// Minimal ambient declaration covering the single exported helper we use.
declare module "theme-change" {
  /**
   * Wires up DaisyUI theme toggles by reading `data-set-theme` / `data-toggle-theme`
   * attributes from the DOM and persisting the choice to localStorage.
   * @param attach When true (default), also binds click listeners to theme controls.
   */
  export function themeChange(attach?: boolean): void;
}
