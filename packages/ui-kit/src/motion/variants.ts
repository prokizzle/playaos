/**
 * Subtle motion class variants (PLA-156).
 *
 * CSS-first per ADR-039 — no `motion/react`. Hover/press/enter live as Tailwind
 * + token-backed CSS so Server Components stay server components. Reduced
 * motion is honored by `motion-reduce:` utilities and the
 * `prefers-reduced-motion` guards in app globals / tokens.css.
 */

/** Parent of a dashboard/list stagger. Pair with `staggerItem` children. */
export const staggerContainer = "stagger-container";

/** Child of `staggerContainer`. nth-child delays live in tokens.css / app globals. */
export const staggerItem = "stagger-item";

/** Interactive card lift (y: -2px). */
export const cardHover =
  "transition-transform duration-200 ease-out hover:-translate-y-0.5 motion-reduce:transition-none motion-reduce:hover:translate-y-0";

/**
 * Modal/panel enter class for JS-mounted surfaces.
 * DaisyUI native `<dialog className="modal">` does not use this class — app
 * globals apply the same scale+fade via `@starting-style` on `.modal-box`.
 */
export const scaleIn = "animate-in fade-in zoom-in-95 duration-200";

/** Toast enter. */
export const slideUp = "animate-in fade-in slide-in-from-bottom-2 duration-200";

/** Primary-button tap. Scale 0.98. */
export const buttonPress =
  "transition-transform duration-200 ease-out active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100";
