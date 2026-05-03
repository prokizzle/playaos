"use client";

import { Menu } from "lucide-react";

export interface DrawerHamburgerProps {
  /**
   * Id of the sibling `<input type="checkbox">` that controls the
   * DaisyUI drawer's open/closed state.
   */
  drawerInputId: string;
  /** Accessible label for the trigger. Defaults to `"open sidebar"`. */
  ariaLabel?: string;
}

/**
 * Keyboard-accessible drawer trigger for the DaisyUI drawer pattern.
 *
 * The DaisyUI drawer uses a hidden `<input type="checkbox">` to track
 * open/closed state. The default DaisyUI markup pairs that checkbox
 * with a sibling `<label htmlFor>` for the trigger, but labels aren't
 * keyboard-activatable (no Enter/Space toggle) and aren't announced
 * as buttons by assistive tech.
 *
 * This component renders a real `<button>` instead — native focus,
 * native Enter/Space activation, native button semantics. The click
 * handler programmatically toggles the checkbox via
 * `document.getElementById(drawerInputId).click()`.
 *
 * Trade-off: requires JS to toggle (vs the CSS-only label/htmlFor
 * mechanism). This component is `"use client"` anyway, so the
 * dependency is already accepted by callers.
 *
 * Lives in `internal/` because consumers shouldn't compose it
 * directly — it's an implementation detail of the layout shells.
 */
export function DrawerHamburger({ drawerInputId, ariaLabel = "open sidebar" }: DrawerHamburgerProps) {
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      className="btn btn-square btn-ghost"
      onClick={() => {
        const input = document.getElementById(drawerInputId) as HTMLInputElement | null;
        input?.click();
      }}
    >
      <Menu className="h-6 w-6" />
    </button>
  );
}
