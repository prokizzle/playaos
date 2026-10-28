/**
 * Design tokens for the WaffleCamp redesign — stamped/chunk aesthetic.
 *
 * The signature look: thick black borders + 3px hard drop shadow on yellow surfaces.
 * Pulled from the Claude Design handoff (`WaffleCamp Redesign.html`).
 *
 * Use these instead of hand-rolling the same border/shadow recipe in every scene.
 */
import type { TextStyle, ViewStyle } from 'react-native';
import { brandColors } from './colors';

/** Brand palette additions used by the redesign. */
export const stampedColors = {
  /** Logo tile fill. Used by the yellow stamped pill behind active nav, day-nums, FAB. */
  yellowBright: '#f5ee2b',
  /** Primary yellow — countdown tile, camp-hero. */
  yellow: '#facc15',
  /** Cream surface for stamped cards. */
  cardCream: '#fffef5',
  /** Soft yellow tint — empty hero placeholder. */
  yellowSoft: '#fef9c3',
  /** Brown ink for body text on yellow tiles (countdown sub, camp-hero meta). */
  barkOnYellow: '#3b2510',
  /** Disco accents from the design palette. */
  discoPink: '#ff3eb5',
  discoCyan: '#34d8ff',
  discoViolet: '#a855f7',
} as const;

/** Eyebrow text (uppercase + tracked) — used everywhere section labels appear. */
export const eyebrowText: TextStyle = {
  fontSize: 11,
  fontWeight: '700',
  letterSpacing: 0.9,
  textTransform: 'uppercase',
};

/** Section title — uppercase, muted, tracked. Used in Camp scene group headers. */
export const sectionTitleText: TextStyle = {
  fontSize: 13,
  fontWeight: '700',
  letterSpacing: 1.3,
  textTransform: 'uppercase',
};

/**
 * Cross-platform hard-drop shadow recipe — typed as ViewStyle so consumers narrow correctly.
 * iOS reads shadow*; Android reads elevation. Both can coexist; each platform ignores the other's.
 *
 * Android note: `elevation` is a single dp value, not an offset, so the visual scale on Android
 * isn't pixel-perfect with iOS. We scale `elevation` with `offset` (defaulting to the same value)
 * so larger stamped surfaces still cast proportionally bigger Android shadows.
 */
export function stampedShadow(opts?: {
  color?: string;
  offset?: number;
  elevation?: number;
}): ViewStyle {
  const offset = opts?.offset ?? 3;
  return {
    shadowColor: opts?.color ?? brandColors.ink,
    shadowOffset: { width: offset, height: offset },
    shadowOpacity: 1,
    shadowRadius: 0,
    elevation: opts?.elevation ?? offset,
  };
}

/**
 * The signature stamped surface: 2px black border + hard drop shadow.
 */
export function stampedSurface(opts?: {
  background?: string;
  borderColor?: string;
  shadowColor?: string;
  offset?: number;
}): ViewStyle {
  return {
    backgroundColor: opts?.background ?? stampedColors.cardCream,
    borderWidth: 2,
    borderColor: opts?.borderColor ?? brandColors.ink,
    ...stampedShadow({ color: opts?.shadowColor, offset: opts?.offset }),
  };
}

/** Smaller offset version — used by chips and day-nums (2px shadow). */
export function stampedSurfaceSmall(opts?: {
  background?: string;
  borderColor?: string;
}): ViewStyle {
  return stampedSurface({ ...opts, offset: 2 });
}

/** Pressed-state transform: shifts content into the shadow's hole. */
export function stampedPressed(offset = 2): ViewStyle {
  return {
    transform: [{ translateX: offset }, { translateY: offset }],
  };
}
