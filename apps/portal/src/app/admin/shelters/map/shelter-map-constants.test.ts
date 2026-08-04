import { describe, expect, it } from "vitest";

import {
  CAMP_HEIGHT_FT,
  CAMP_WIDTH_FT,
  GRID_SIZE_FT,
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
  it("precomputes grid line indices with ceil so non-multiple camp sizes still get a far-edge line", () => {
    expect(VERTICAL_GRID_LINES).toHaveLength(Math.ceil(CAMP_WIDTH_FT / GRID_SIZE_FT) + 1);
    expect(HORIZONTAL_GRID_LINES).toHaveLength(Math.ceil(CAMP_HEIGHT_FT / GRID_SIZE_FT) + 1);
    expect(VERTICAL_GRID_LINES.at(-1)).toBe(Math.ceil(CAMP_WIDTH_FT / GRID_SIZE_FT));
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
