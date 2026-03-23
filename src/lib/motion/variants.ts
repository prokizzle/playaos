/**
 * PlayaOS motion design tokens.
 * "Subtle" philosophy — micro-interactions only, no page transitions.
 * Import these variants into client components that need animation.
 */

/** Fade-in on mount — for cards, sections, page content */
export const fadeIn = {
  initial: { opacity: 0, y: 6 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.2, ease: [0.4, 0, 0.2, 1] },
} as const;

/** Staggered children — for lists, grids, stat cards */
export const staggerContainer = {
  animate: { transition: { staggerChildren: 0.05 } },
} as const;

export const staggerItem = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.2, ease: [0.4, 0, 0.2, 1] },
} as const;

/** Card hover lift — subtle elevation increase */
export const cardHover = {
  whileHover: { y: -2, transition: { duration: 0.15 } },
} as const;

/** Button press — tactile micro-interaction */
export const buttonPress = {
  whileTap: { scale: 0.98 },
  transition: { type: "spring" as const, stiffness: 400, damping: 20 },
} as const;

/** Scale in — for modals, popovers, dropdowns */
export const scaleIn = {
  initial: { opacity: 0, scale: 0.95 },
  animate: { opacity: 1, scale: 1 },
  exit: { opacity: 0, scale: 0.95 },
  transition: { duration: 0.15, ease: [0.4, 0, 0.2, 1] },
} as const;

/** Slide in from bottom — for toasts, bottom sheets */
export const slideUp = {
  initial: { opacity: 0, y: 16 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: 16 },
  transition: { duration: 0.2, ease: [0.4, 0, 0.2, 1] },
} as const;
