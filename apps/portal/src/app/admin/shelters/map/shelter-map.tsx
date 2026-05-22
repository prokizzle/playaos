"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { useRouter } from "next/navigation";

import { Move, Printer, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";

import { clearShelterPlacement, updateShelterPlacement } from "../actions";
import { useMapInteraction } from "./use-map-interaction";

// Camp dimensions: 200' x 250'
const CAMP_WIDTH_FT = 200;
const CAMP_HEIGHT_FT = 250;
const GRID_SIZE_FT = 10; // 10-foot grid cells

/** Snap a position in feet to the grid (nearest multiple of GRID_SIZE_FT) */
function snapToGrid(ft: number): number {
  return Math.round(ft / GRID_SIZE_FT) * GRID_SIZE_FT;
}

// Pre-computed grid line indices for stable keys
const VERTICAL_GRID_LINES = Array.from({ length: CAMP_WIDTH_FT / GRID_SIZE_FT + 1 }, (_, i) => i);
const HORIZONTAL_GRID_LINES = Array.from({ length: CAMP_HEIGHT_FT / GRID_SIZE_FT + 1 }, (_, i) => i);
const SCALE_MARKERS_X = Array.from({ length: CAMP_WIDTH_FT / 50 + 1 }, (_, i) => i * 50);
const SCALE_MARKERS_Y = Array.from({ length: CAMP_HEIGHT_FT / 50 + 1 }, (_, i) => i * 50);

// Shelter type dimensions (approximate footprint in feet).
// `colorFaint` + `borderFaint` use Tailwind v4 slash opacity literals
// (v4 removed `bg-opacity-*` / `border-opacity-*` utilities).
const SHELTER_SIZES: Record<
  string,
  { width: number; height: number; color: string; colorFaint: string; borderFaint: string; textColor: string }
> = {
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

interface Shelter {
  id: string;
  name: string | null;
  shelter_type: string;
  rv_length_ft: number | null;
  owner_name: string;
  map_x: number | null;
  map_y: number | null;
}

interface DragState {
  shelter: Shelter;
  grabOffsetFt: { x: number; y: number };
  currentPosFt: { x: number; y: number } | null;
  hasCollision: boolean;
  source: "sidebar" | "grid";
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

interface ShelterMapProps {
  shelters: Shelter[];
}

export function ShelterMap({ shelters }: ShelterMapProps) {
  const router = useRouter();
  const { zoom, transformStyle, isPanning, handleWheel, zoomTo, startPan, updatePan, endPan } = useMapInteraction();

  const [dragState, setDragState] = useState<DragState | null>(null);
  const [isPending, setIsPending] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const mapRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);

  const gridWidth = CAMP_WIDTH_FT * zoom;
  const gridHeight = CAMP_HEIGHT_FT * zoom;

  /** Shelter dimensions in feet */
  const getShelterSizeFt = useCallback((shelter: Shelter) => {
    const base = SHELTER_SIZES[shelter.shelter_type] || SHELTER_SIZES.other;
    const widthFt =
      (shelter.shelter_type === "rv" || shelter.shelter_type === "trailer") && shelter.rv_length_ft
        ? shelter.rv_length_ft
        : base.width;
    return { widthFt, heightFt: base.height };
  }, []);

  const getShelterSize = useCallback(
    (shelter: Shelter) => {
      const { widthFt, heightFt } = getShelterSizeFt(shelter);
      const base = SHELTER_SIZES[shelter.shelter_type] || SHELTER_SIZES.other;
      return {
        width: widthFt * zoom,
        height: heightFt * zoom,
        color: base.color,
        colorFaint: base.colorFaint,
        borderFaint: base.borderFaint,
        textColor: base.textColor,
      };
    },
    [zoom, getShelterSizeFt],
  );

  const placedShelters = shelters.filter((s) => s.map_x !== null && s.map_y !== null);
  const unplacedShelters = shelters.filter((s) => s.map_x === null || s.map_y === null);

  /** Check if a position collides with any placed shelter (excluding draggedId) */
  const checkCollision = useCallback(
    (posFt: { x: number; y: number }, shelter: Shelter): boolean => {
      const { widthFt, heightFt } = getShelterSizeFt(shelter);
      const candidate: Rect = { x: posFt.x, y: posFt.y, w: widthFt, h: heightFt };

      for (const placed of placedShelters) {
        if (placed.id === shelter.id) continue;
        const ps = getShelterSizeFt(placed);
        const existing: Rect = {
          x: placed.map_x ?? 0,
          y: placed.map_y ?? 0,
          w: ps.widthFt,
          h: ps.heightFt,
        };
        if (rectsOverlap(candidate, existing)) return true;
      }
      return false;
    },
    [placedShelters, getShelterSizeFt],
  );

  /** Compute snapped position, accounting for grab offset */
  function computeSnappedPosition(
    clientX: number,
    clientY: number,
    shelter: Shelter,
    grabOffsetFt: { x: number; y: number },
  ): { x: number; y: number } | null {
    if (!mapRef.current) return null;
    const rect = mapRef.current.getBoundingClientRect();
    const rawTopLeftX = (clientX - rect.left) / zoom - grabOffsetFt.x;
    const rawTopLeftY = (clientY - rect.top) / zoom - grabOffsetFt.y;
    const snappedX = snapToGrid(rawTopLeftX);
    const snappedY = snapToGrid(rawTopLeftY);
    const { widthFt, heightFt } = getShelterSizeFt(shelter);
    const maxX = Math.max(0, CAMP_WIDTH_FT - widthFt);
    const maxY = Math.max(0, CAMP_HEIGHT_FT - heightFt);
    return {
      x: Math.max(0, Math.min(snappedX, maxX)),
      y: Math.max(0, Math.min(snappedY, maxY)),
    };
  }

  /** Update tooltip position via DOM ref (avoids per-pixel re-renders) */
  function updateTooltip(clientX: number, clientY: number, pos: { x: number; y: number } | null) {
    if (!tooltipRef.current || !viewportRef.current) return;
    if (!pos) {
      tooltipRef.current.style.display = "none";
      return;
    }
    const vpRect = viewportRef.current.getBoundingClientRect();
    tooltipRef.current.style.display = "block";
    tooltipRef.current.style.left = `${clientX - vpRect.left + 16}px`;
    tooltipRef.current.style.top = `${clientY - vpRect.top - 8}px`;
    tooltipRef.current.textContent = `${pos.x}', ${pos.y}'`;
  }

  // --- Pointer event handlers ---

  /** Start dragging from sidebar */
  function handleSidebarPointerDown(e: React.PointerEvent, shelter: Shelter) {
    if (e.button !== 0) return;
    e.preventDefault();
    // Capture on the VIEWPORT (the element that owns onPointerMove/onPointerUp),
    // not on this sidebar element. This guarantees pointerup fires even when
    // the user releases outside the viewport (otherwise dragState would get
    // stuck). Capturing on the sidebar element instead would redirect events
    // away from the viewport — see commit history for the round-3 fix.
    viewportRef.current?.setPointerCapture(e.pointerId);
    const { widthFt, heightFt } = getShelterSizeFt(shelter);
    setDragState({
      shelter,
      grabOffsetFt: { x: widthFt / 2, y: heightFt / 2 },
      currentPosFt: null,
      hasCollision: false,
      source: "sidebar",
    });
  }

  /** Start dragging a placed shelter on the grid */
  function handlePlacedPointerDown(e: React.PointerEvent, shelter: Shelter) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation(); // Prevent pan
    // Capture on viewport (same reason as sidebar) so pointerup outside the
    // viewport still hits the viewport's handler and clears drag state.
    viewportRef.current?.setPointerCapture(e.pointerId);

    if (!mapRef.current) return;
    const gridRect = mapRef.current.getBoundingClientRect();
    const shelterX = (shelter.map_x ?? 0) * zoom + gridRect.left;
    const shelterY = (shelter.map_y ?? 0) * zoom + gridRect.top;
    const grabOffsetFt = {
      x: (e.clientX - shelterX) / zoom,
      y: (e.clientY - shelterY) / zoom,
    };

    setDragState({
      shelter,
      grabOffsetFt,
      currentPosFt: { x: shelter.map_x ?? 0, y: shelter.map_y ?? 0 },
      hasCollision: false,
      source: "grid",
    });
  }

  /** Pointer move — update snap position and collision */
  function handlePointerMove(e: React.PointerEvent) {
    // Handle pan
    if (isPanning) {
      updatePan(e.clientX, e.clientY);
      return;
    }

    if (!dragState) return;
    const pos = computeSnappedPosition(e.clientX, e.clientY, dragState.shelter, dragState.grabOffsetFt);
    const hasCollision = pos ? checkCollision(pos, dragState.shelter) : false;
    setDragState((prev) => (prev ? { ...prev, currentPosFt: pos, hasCollision } : null));
    updateTooltip(e.clientX, e.clientY, pos);
  }

  /** Pointer up — commit drop or cancel */
  async function handlePointerUp(_e: React.PointerEvent) {
    // End pan
    if (isPanning) {
      endPan();
      return;
    }

    if (!dragState) return;
    const { shelter, currentPosFt, hasCollision } = dragState;
    updateTooltip(0, 0, null);
    setDragState(null);

    if (!currentPosFt || hasCollision) return;

    setActionError(null);
    setIsPending(true);
    try {
      const result = await updateShelterPlacement(shelter.id, currentPosFt.x, currentPosFt.y);
      if (result.success) {
        router.refresh();
      } else {
        setActionError(result.error ?? "Failed to update placement");
      }
    } catch {
      setActionError("Failed to update placement");
    } finally {
      setIsPending(false);
    }
  }

  /** Grid background pointer down — start pan */
  function handleGridPointerDown(e: React.PointerEvent) {
    if (e.button !== 0 || dragState) return;
    e.preventDefault();
    startPan(e.clientX, e.clientY);
  }

  /** Escape key cancels drag */
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && dragState) {
        setDragState(null);
        if (tooltipRef.current) {
          tooltipRef.current.style.display = "none";
        }
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [dragState]);

  async function handleClearPlacement(shelterId: string) {
    setActionError(null);
    setIsPending(true);
    try {
      const result = await clearShelterPlacement(shelterId);
      if (result.success) {
        router.refresh();
      } else {
        setActionError(result.error ?? "Failed to clear placement");
      }
    } catch {
      setActionError("Failed to clear placement");
    } finally {
      setIsPending(false);
    }
  }

  function handlePrint() {
    window.print();
  }

  const viewportWidth = viewportRef.current?.clientWidth ?? 800;
  const viewportHeight = viewportRef.current?.clientHeight ?? 600;

  return (
    <div className="flex flex-col gap-3">
      {actionError && (
        <div role="alert" className="alert alert-error">
          <span>{actionError}</span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setActionError(null)}
            aria-label="Dismiss error"
          >
            Dismiss
          </button>
        </div>
      )}
      <div className="flex gap-6">
        {/* Sidebar: Unplaced Shelters */}
        <div className="w-64 shrink-0 print:hidden">
          <div className="card border bg-base-100">
            <div className="card-body p-4">
              <h3 className="font-semibold">Unplaced Shelters</h3>
              <p className="mb-2 text-base-content/60 text-xs">Drag shelters onto the map</p>
              <div className="max-h-96 space-y-2 overflow-y-auto">
                {unplacedShelters.map((shelter) => {
                  const size = getShelterSize(shelter);
                  return (
                    <div
                      key={shelter.id}
                      onPointerDown={(e) => handleSidebarPointerDown(e, shelter)}
                      className={`cursor-move select-none rounded border p-2 hover:border-primary ${size.colorFaint} ${size.borderFaint} touch-none`}
                    >
                      <div className="flex items-center gap-2">
                        <Move className="h-4 w-4 text-base-content/60" />
                        <div className="text-sm">
                          <div className="truncate font-medium">{shelter.name || shelter.owner_name}</div>
                          <div className="text-base-content/60 text-xs">
                            {shelter.shelter_type.toUpperCase()}
                            {shelter.rv_length_ft && ` (${shelter.rv_length_ft}')`}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
                {unplacedShelters.length === 0 && (
                  <p className="py-4 text-center text-base-content/60 text-sm">All shelters placed!</p>
                )}
              </div>
            </div>
          </div>

          {/* Legend */}
          <div className="card mt-4 border bg-base-100">
            <div className="card-body p-4">
              <h3 className="font-semibold">Legend</h3>
              <div className="space-y-1">
                {Object.entries(SHELTER_SIZES).map(([type, { color }]) => (
                  <div key={type} className="flex items-center gap-2 text-sm">
                    <div className={`h-4 w-4 rounded ${color}`} />
                    <span className="capitalize">{type}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Map Area */}
        <div className="flex-1">
          {/* Controls */}
          <div className="mb-4 flex items-center gap-4 print:hidden">
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => zoomTo(zoom - 0.5, viewportWidth, viewportHeight)}
                aria-label="Zoom out"
              >
                <ZoomOut className="h-4 w-4" aria-hidden="true" />
              </button>
              <span className="w-16 text-center text-sm">{zoom}x</span>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => zoomTo(zoom + 0.5, viewportWidth, viewportHeight)}
                aria-label="Zoom in"
              >
                <ZoomIn className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <button type="button" className="btn btn-sm btn-outline" onClick={handlePrint} aria-label="Print map">
              <Printer className="mr-2 h-4 w-4" aria-hidden="true" />
              Print Map
            </button>
            <div className="text-base-content/60 text-sm">
              {CAMP_WIDTH_FT}' x {CAMP_HEIGHT_FT}' | Grid: {GRID_SIZE_FT}' squares
            </div>
          </div>

          {/* Viewport → Pan layer → Grid */}
          <div
            ref={viewportRef}
            className="relative overflow-hidden rounded-lg border bg-base-100"
            style={{ cursor: isPanning ? "grabbing" : dragState ? "crosshair" : "grab" }}
            onWheel={handleWheel}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={() => {
              setDragState(null);
              endPan();
            }}
          >
            {/* Coordinate tooltip */}
            <div
              ref={tooltipRef}
              className="pointer-events-none absolute z-50 hidden rounded bg-neutral px-2 py-0.5 font-mono text-neutral-content text-xs shadow"
              style={{ display: "none" }}
            />

            {/* Pan layer */}
            <div className="print:!transform-none" style={{ transform: transformStyle }}>
              {/* Grid */}
              <div
                ref={mapRef}
                className="relative touch-none print:overflow-visible"
                style={{ width: gridWidth, height: gridHeight }}
                onPointerDown={handleGridPointerDown}
                role="application"
                aria-label="Camp layout grid for shelter placement"
              >
                {/* Grid lines */}
                <svg
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0"
                  width={gridWidth}
                  height={gridHeight}
                >
                  {VERTICAL_GRID_LINES.map((i) => (
                    <line
                      key={`v-${i}`}
                      x1={i * GRID_SIZE_FT * zoom}
                      y1={0}
                      x2={i * GRID_SIZE_FT * zoom}
                      y2={gridHeight}
                      stroke="oklch(var(--b3))"
                      strokeWidth={i % 5 === 0 ? 2 : 1}
                    />
                  ))}
                  {HORIZONTAL_GRID_LINES.map((i) => (
                    <line
                      key={`h-${i}`}
                      x1={0}
                      y1={i * GRID_SIZE_FT * zoom}
                      x2={gridWidth}
                      y2={i * GRID_SIZE_FT * zoom}
                      stroke="oklch(var(--b3))"
                      strokeWidth={i % 5 === 0 ? 2 : 1}
                    />
                  ))}
                  {SCALE_MARKERS_X.map((feet) => (
                    <text
                      key={`scale-x-${feet}`}
                      x={(feet / 50) * 50 * zoom}
                      y={12}
                      fontSize={10}
                      fill="oklch(var(--bc) / 0.5)"
                    >
                      {feet}'
                    </text>
                  ))}
                  {SCALE_MARKERS_Y.map((feet) => (
                    <text
                      key={`scale-y-${feet}`}
                      x={4}
                      y={(feet / 50) * 50 * zoom + 12}
                      fontSize={10}
                      fill="oklch(var(--bc) / 0.5)"
                    >
                      {feet}'
                    </text>
                  ))}
                </svg>

                {/* Placed shelters */}
                {placedShelters.map((shelter) => {
                  const size = getShelterSize(shelter);
                  const isBeingDragged = dragState?.shelter.id === shelter.id;
                  return (
                    <div
                      key={shelter.id}
                      onPointerDown={(e) => handlePlacedPointerDown(e, shelter)}
                      className={`absolute cursor-move select-none ${size.color} ${size.textColor} group flex touch-none items-center justify-center rounded border-2 border-base-100 font-medium text-xs shadow-md ${isBeingDragged ? "opacity-30" : ""}`}
                      style={{
                        left: (shelter.map_x ?? 0) * zoom,
                        top: (shelter.map_y ?? 0) * zoom,
                        width: size.width,
                        height: size.height,
                        opacity: isPending ? 0.5 : isBeingDragged ? 0.3 : 1,
                      }}
                      title={`${shelter.name || shelter.owner_name} (${shelter.shelter_type})`}
                    >
                      <span className="truncate px-1 print:text-[8px]">
                        {shelter.name || shelter.owner_name?.split(" ")[0]}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleClearPlacement(shelter.id);
                        }}
                        className="absolute -top-2 -right-2 flex h-5 w-5 items-center justify-center rounded-full bg-error text-error-content opacity-0 transition-opacity group-hover:opacity-100 print:hidden"
                        title="Remove from map"
                        aria-label={`Remove ${shelter.name || shelter.owner_name || "shelter"} from map`}
                      >
                        <RotateCcw className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </div>
                  );
                })}

                {/* Snap preview while dragging */}
                {dragState?.currentPosFt && (
                  <div
                    aria-hidden
                    className={`pointer-events-none absolute rounded border-2 border-dashed ${
                      dragState.hasCollision ? "border-error bg-error/20" : "border-primary bg-primary/10"
                    }`}
                    style={{
                      left: dragState.currentPosFt.x * zoom,
                      top: dragState.currentPosFt.y * zoom,
                      width: getShelterSize(dragState.shelter).width,
                      height: getShelterSize(dragState.shelter).height,
                    }}
                  />
                )}

                {/* Drop zone overlay while dragging */}
                {dragState && <div className="pointer-events-none absolute inset-0 bg-primary/5" />}
              </div>
            </div>
          </div>

          {/* Stats */}
          <div className="mt-4 flex gap-4 text-base-content/60 text-sm print:hidden">
            <span>Placed: {placedShelters.length}</span>
            <span>Unplaced: {unplacedShelters.length}</span>
            <span>Total: {shelters.length}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
