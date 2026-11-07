"use client";

import { Button } from "@playaos/ui-kit";
import { RotateCcw } from "lucide-react";

import {
  CAMP_HEIGHT_FT,
  CAMP_WIDTH_FT,
  GRID_SIZE_FT,
  HORIZONTAL_GRID_LINES,
  SCALE_MARKERS_X,
  SCALE_MARKERS_Y,
  type Shelter,
  VERTICAL_GRID_LINES,
} from "./shelter-map-constants";
import { ShelterMapControls } from "./shelter-map-controls";
import { ShelterSidebar } from "./shelter-sidebar";
import { useMapInteraction } from "./use-map-interaction";
import { useShelterDrag } from "./use-shelter-drag";

interface ShelterMapProps {
  shelters: Shelter[];
  /** The rendered scope's token; null shows the map read-only (an archived event). */
  scopeToken: string | null;
}

export function ShelterMap({ shelters, scopeToken }: ShelterMapProps) {
  const { zoom, transformStyle, isPanning, handleWheel, zoomTo, startPan, updatePan, endPan } = useMapInteraction();
  const {
    mapRef,
    viewportRef,
    tooltipRef,
    dragState,
    isPending,
    actionError,
    setActionError,
    placedShelters,
    unplacedShelters,
    getShelterSize,
    handleSidebarPointerDown,
    handlePlacedPointerDown,
    handlePointerMove,
    handlePointerUp,
    handleGridPointerDown,
    handlePointerCancel,
    handleClearPlacement,
  } = useShelterDrag(shelters, zoom, { isPanning, startPan, updatePan, endPan }, scopeToken);

  const gridWidth = CAMP_WIDTH_FT * zoom;
  const gridHeight = CAMP_HEIGHT_FT * zoom;

  function handlePrint() {
    window.print();
  }

  // Read the viewport's actual size at click time rather than capturing it during render,
  // when viewportRef.current may still be null on the very first render.
  function zoomBy(delta: number) {
    const viewportWidth = viewportRef.current?.clientWidth ?? 800;
    const viewportHeight = viewportRef.current?.clientHeight ?? 600;
    zoomTo(zoom + delta, viewportWidth, viewportHeight);
  }

  return (
    <div className="flex flex-col gap-3">
      {actionError && (
        <div role="alert" className="alert alert-error">
          <span>{actionError}</span>
          <Button variant="ghost" size="sm" onClick={() => setActionError(null)} aria-label="Dismiss error">
            Dismiss
          </Button>
        </div>
      )}
      <div className="flex gap-6">
        <ShelterSidebar
          unplacedShelters={unplacedShelters}
          getShelterSize={getShelterSize}
          onShelterPointerDown={handleSidebarPointerDown}
        />

        {/* Map Area */}
        <div className="flex-1">
          <ShelterMapControls
            zoom={zoom}
            onZoomOut={() => zoomBy(-0.5)}
            onZoomIn={() => zoomBy(0.5)}
            onPrint={handlePrint}
          />

          {/* Viewport → Pan layer → Grid */}
          <div
            ref={viewportRef}
            className="relative overflow-hidden rounded-lg border bg-base-100"
            style={{ cursor: isPanning ? "grabbing" : dragState ? "crosshair" : "grab" }}
            onWheel={handleWheel}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerCancel}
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
