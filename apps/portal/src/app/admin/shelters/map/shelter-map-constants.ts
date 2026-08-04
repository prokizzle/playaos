/** Camp dimensions and shelter footprint constants for the placement map. */

export const CAMP_WIDTH_FT = 200;
export const CAMP_HEIGHT_FT = 250;
export const GRID_SIZE_FT = 10; // 10-foot grid cells

/** Snap a position in feet to the grid (nearest multiple of GRID_SIZE_FT) */
export function snapToGrid(ft: number): number {
  return Math.round(ft / GRID_SIZE_FT) * GRID_SIZE_FT;
}

const SCALE_MARKER_SPACING_FT = 50;

/**
 * Indices of the grid lines spanning `extentFt` at `stepFt` intervals, inclusive
 * of both edges.
 *
 * Math.ceil so an extent that is not an exact multiple of the step still gets a
 * line past the far edge, rather than a fractional `length` that Array.from
 * silently truncates. Exported so that branch is reachable from a test — the
 * module-level constants below all divide evenly, so they cannot exercise it.
 */
export function gridLineIndices(extentFt: number, stepFt: number): number[] {
  return Array.from({ length: Math.ceil(extentFt / stepFt) + 1 }, (_, i) => i);
}

export const VERTICAL_GRID_LINES = gridLineIndices(CAMP_WIDTH_FT, GRID_SIZE_FT);
export const HORIZONTAL_GRID_LINES = gridLineIndices(CAMP_HEIGHT_FT, GRID_SIZE_FT);
export const SCALE_MARKERS_X = gridLineIndices(CAMP_WIDTH_FT, SCALE_MARKER_SPACING_FT).map(
  (i) => i * SCALE_MARKER_SPACING_FT,
);
export const SCALE_MARKERS_Y = gridLineIndices(CAMP_HEIGHT_FT, SCALE_MARKER_SPACING_FT).map(
  (i) => i * SCALE_MARKER_SPACING_FT,
);

// Shelter type dimensions (approximate footprint in feet).
// `colorFaint` + `borderFaint` use Tailwind v4 slash opacity literals
// (v4 removed `bg-opacity-*` / `border-opacity-*` utilities).
export interface ShelterSize {
  width: number;
  height: number;
  color: string;
  colorFaint: string;
  borderFaint: string;
  textColor: string;
}

// Indexed by shelter_type, which arrives from the DB as a plain string, so the
// index signature stays open. `other` is intersected as a required key because
// every lookup falls back to it (`SHELTER_SIZES[type] || SHELTER_SIZES.other`) —
// this makes deleting it a compile error instead of a runtime undefined.
export const SHELTER_SIZES: Record<string, ShelterSize> & { other: ShelterSize } = {
  rv: {
    width: 30,
    height: 10,
    color: "bg-primary",
    colorFaint: "bg-primary/20",
    borderFaint: "border-primary/50",
    textColor: "text-primary-content",
  },
  shiftpod: {
    width: 12,
    height: 12,
    color: "bg-success",
    colorFaint: "bg-success/20",
    borderFaint: "border-success/50",
    textColor: "text-success-content",
  },
  tent: {
    width: 10,
    height: 10,
    color: "bg-warning",
    colorFaint: "bg-warning/20",
    borderFaint: "border-warning/50",
    textColor: "text-warning-content",
  },
  hexayurt: {
    width: 12,
    height: 12,
    color: "bg-secondary",
    colorFaint: "bg-secondary/20",
    borderFaint: "border-secondary/50",
    textColor: "text-secondary-content",
  },
  car: {
    width: 15,
    height: 6,
    color: "bg-accent",
    colorFaint: "bg-accent/20",
    borderFaint: "border-accent/50",
    textColor: "text-accent-content",
  },
  truck: {
    width: 20,
    height: 7,
    color: "bg-error",
    colorFaint: "bg-error/20",
    borderFaint: "border-error/50",
    textColor: "text-error-content",
  },
  van: {
    width: 18,
    height: 7,
    color: "bg-warning",
    colorFaint: "bg-warning/20",
    borderFaint: "border-warning/50",
    textColor: "text-warning-content",
  },
  trailer: {
    width: 30,
    height: 10,
    color: "bg-info",
    colorFaint: "bg-info/20",
    borderFaint: "border-info/50",
    textColor: "text-info-content",
  },
  other: {
    width: 10,
    height: 10,
    color: "bg-neutral",
    colorFaint: "bg-neutral/20",
    borderFaint: "border-neutral/50",
    textColor: "text-neutral-content",
  },
};

export interface Shelter {
  id: string;
  name: string | null;
  shelter_type: string;
  rv_length_ft: number | null;
  owner_name: string;
  map_x: number | null;
  map_y: number | null;
}

export interface DragState {
  shelter: Shelter;
  grabOffsetFt: { x: number; y: number };
  currentPosFt: { x: number; y: number } | null;
  hasCollision: boolean;
  source: "sidebar" | "grid";
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}
