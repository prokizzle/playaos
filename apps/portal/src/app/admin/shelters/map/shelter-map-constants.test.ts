import { describe, expect, it } from "vitest";

import {
  CAMP_HEIGHT_FT,
  CAMP_WIDTH_FT,
  GRID_SIZE_FT,
  gridLineIndices,
  HORIZONTAL_GRID_LINES,
  rectsOverlap,
  SCALE_MARKERS_X,
  SCALE_MARKERS_Y,
  SHELTER_SIZES,
  snapToGrid,
  VERTICAL_GRID_LINES,
} from "./shelter-map-constants";

describe("snapToGrid", () => {
  it("snaps to the nearest 10-foot grid cell", () => {
    expect(snapToGrid(0)).toBe(0);
    expect(snapToGrid(4)).toBe(0);
    expect(snapToGrid(5)).toBe(10);
    expect(snapToGrid(14)).toBe(10);
    expect(snapToGrid(15)).toBe(20);
    expect(snapToGrid(199)).toBe(200);
  });
});

describe("precomputed map geometry", () => {
  // Concrete values rather than recomputing the source expression: asserting
  // toHaveLength(Math.ceil(CAMP_WIDTH_FT / GRID_SIZE_FT) + 1) passes whether the
  // source uses ceil or floor, because the constants divide evenly today.
  // The module-level constants all divide evenly (200/10, 250/10, 200/50, 250/50),
  // so they cannot distinguish ceil from floor. This exercises the helper directly
  // with a non-multiple extent, which is the only way to pin that behaviour.
  it("adds a line past the far edge when the extent is not a multiple of the step", () => {
    expect(gridLineIndices(205, 10)).toHaveLength(22); // ceil(20.5) + 1; floor would give 21
    expect(gridLineIndices(205, 10).at(-1)).toBe(21);
    expect(gridLineIndices(201, 50)).toHaveLength(6); // ceil(4.02) + 1; floor would give 5
  });

  it("is inclusive of both edges when the extent divides evenly", () => {
    expect(gridLineIndices(200, 10)).toHaveLength(21);
    expect(gridLineIndices(200, 10)[0]).toBe(0);
    expect(gridLineIndices(200, 10).at(-1)).toBe(20);
  });

  it("precomputes a grid line at every cell boundary plus the far edge", () => {
    expect(CAMP_WIDTH_FT).toBe(200);
    expect(CAMP_HEIGHT_FT).toBe(250);
    expect(GRID_SIZE_FT).toBe(10);

    expect(VERTICAL_GRID_LINES).toHaveLength(21); // 0..20 inclusive over 200ft
    expect(HORIZONTAL_GRID_LINES).toHaveLength(26); // 0..25 inclusive over 250ft
    expect(VERTICAL_GRID_LINES[0]).toBe(0);
    expect(VERTICAL_GRID_LINES.at(-1)).toBe(20);
    expect(HORIZONTAL_GRID_LINES.at(-1)).toBe(25);
  });

  it("places scale markers every 50 feet through the camp bounds", () => {
    expect(SCALE_MARKERS_X[0]).toBe(0);
    expect(SCALE_MARKERS_X.at(-1)).toBe(200);
    expect(SCALE_MARKERS_Y.at(-1)).toBe(250);
  });
});

describe("SHELTER_SIZES", () => {
  it("falls back to other for unknown shelter types from the DB", () => {
    const size = SHELTER_SIZES.mystery_db_type ?? SHELTER_SIZES.other;
    expect(size).toEqual(SHELTER_SIZES.other);
  });
});

describe("rectsOverlap", () => {
  it("detects overlapping footprints", () => {
    expect(rectsOverlap({ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: 5, w: 10, h: 10 })).toBe(true);
  });

  it("treats edge-adjacent rects as non-overlapping", () => {
    expect(rectsOverlap({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 0, w: 10, h: 10 })).toBe(false);
    expect(rectsOverlap({ x: 0, y: 0, w: 10, h: 10 }, { x: 0, y: 10, w: 10, h: 10 })).toBe(false);
  });

  it("treats nested rects as overlapping", () => {
    expect(rectsOverlap({ x: 0, y: 0, w: 30, h: 30 }, { x: 10, y: 10, w: 5, h: 5 })).toBe(true);
  });
});
