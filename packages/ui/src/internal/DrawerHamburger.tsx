"use client";

import { useEffect, useState } from "react";

import { Menu } from "lucide-react";

export interface DrawerHamburgerProps {
  /**
   * Id of the sibling `<input type="checkbox">` that controls the
   * DaisyUI drawer's open/closed state. Used to programmatically
   * toggle the drawer and to subscribe to its `change` event for
   * `aria-expanded` mirroring.
   */
  drawerInputId: string;
  /**
   * Id of the disclosed region — the sidebar panel itself (typically
   * the `<aside>` inside `.drawer-side`). Used for `aria-controls` so
   * screen readers announce which region the trigger expands. Required
   * for the disclosure pattern to be complete.
   */
  controlledRegionId: string;
  /**
   * Initial open state for SSR — sets `aria-expanded` correctly on
   * first paint. Defaults to `false` (drawer closed) since that's the
   * common case. Pass `true` if the shell is rendering with the
   * checkbox `defaultChecked`. The useEffect below still subscribes
   * to the checkbox after mount and overrides this if the actual
   * state differs.
   */
  defaultOpen?: boolean;
  /** Accessible label for the trigger. Defaults to `"open sidebar"`. */
  ariaLabel?: string;
}

/**
 * Keyboard-accessible drawer trigger for the DaisyUI drawer pattern.
 *
 * The DaisyUI drawer uses a hidden `<input type="checkbox">` to track
 * open/closed state. The default DaisyUI markup pairs that checkbox
 * with a sibling `<label htmlFor>` for the trigger, but labels aren't
 * keyboard-activatable (no Enter/Space toggle), aren't announced as
 * buttons by assistive tech, and don't expose `aria-expanded` /
 * `aria-controls` for screen-reader state awareness.
 *
 * This component renders a real `<button>` with the full disclosure
 * pattern:
 * - Native focus + Enter/Space activation (button semantics).
 * - `aria-expanded` mirrors the checkbox state — keeps screen readers
 *   informed about whether the drawer is currently open.
 * - `aria-controls` points at the disclosed region (the sidebar
 *   `<aside>` panel — passed as `controlledRegionId`), not at the
 *   hidden checkbox toggle. Disclosure pattern requires the referenced
 *   id to be the visible region screen readers will navigate to.
 * - Document-level `Escape` key handler closes the drawer when it's
 *   open. No-op when closed so it doesn't interfere with other Escape
 *   handlers on the page. The listener is attached at the document
 *   bubble phase, so well-behaved nested widgets (menus, dialogs) that
 *   call `event.stopPropagation()` on Escape will close themselves
 *   first without also closing the drawer.
 *
 * State is read from the checkbox via a `change`-event listener (vs
 * lifting state up into the shell), which keeps the parent shells
 * server-component-friendly. The checkbox stays the source of truth;
 * this component just mirrors its value for ARIA and listens for
 * keyboard close.
 *
 * Known limitation: each instance registers a document-level Escape
 * listener. With multiple shells on the same page (rare — shell
 * layouts are typically page-level and mutually exclusive), a single
 * Escape closes every open drawer. Acceptable for now since the
 * shells aren't designed to nest; revisit if a real consumer hits it.
 *
 * Lives in `internal/` because consumers shouldn't compose it
 * directly — it's an implementation detail of the layout shells.
 */
export function DrawerHamburger({
  drawerInputId,
  controlledRegionId,
  defaultOpen = false,
  ariaLabel = "open sidebar",
}: DrawerHamburgerProps) {
  const [isOpen, setIsOpen] = useState(defaultOpen);

  useEffect(() => {
    const input = document.getElementById(drawerInputId) as HTMLInputElement | null;
    if (!input) return;

    // Sync initial state in case the drawer was already open at mount
    // (e.g. SSR-rendered with `defaultChecked`).
    setIsOpen(input.checked);

    function handleChange() {
      // Non-null because we returned early above if `input` was null;
      // re-fetch by id in case the listener fires after a remount race.
      const current = document.getElementById(drawerInputId) as HTMLInputElement | null;
      if (current) setIsOpen(current.checked);
    }

    function handleKeyDown(event: KeyboardEvent) {
      // Escape only does work when the drawer is open. No-op otherwise
      // so we don't interfere with other Escape handlers (modals, menus).
      if (event.key !== "Escape") return;
      // If a nested widget already handled this Escape (called
      // preventDefault), skip — they "won" the dismiss. This pairs
      // with bubble-phase listening so widgets that stopPropagation
      // are also handled correctly (their Escape never reaches us).
      if (event.defaultPrevented) return;
      const current = document.getElementById(drawerInputId) as HTMLInputElement | null;
      if (!current?.checked) return;
      event.preventDefault();
      current.click();
    }

    input.addEventListener("change", handleChange);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      input.removeEventListener("change", handleChange);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [drawerInputId]);

  return (
    <button
      type="button"
      aria-label={ariaLabel}
      aria-expanded={isOpen}
      aria-controls={controlledRegionId}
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
