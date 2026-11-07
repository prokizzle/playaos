import { useCallback, useEffect, useRef, useState } from "react";

import { useRouter } from "next/navigation";

import { clearShelterPlacement, updateShelterPlacement } from "../actions";
import {
  CAMP_HEIGHT_FT,
  CAMP_WIDTH_FT,
  type DragState,
  type Rect,
  rectsOverlap,
  SHELTER_SIZES,
  type Shelter,
  snapToGrid,
} from "./shelter-map-constants";

interface PanControls {
  isPanning: boolean;
  startPan: (clientX: number, clientY: number) => void;
  updatePan: (clientX: number, clientY: number) => void;
  endPan: () => void;
}

/**
 * Drag-and-drop placement of shelters onto the camp grid, plus the server-action calls that persist it.
 * `scopeToken` is the scope the page rendered (ADR-132); null renders the map read-only (an archived event).
 */
export function useShelterDrag(shelters: Shelter[], zoom: number, pan: PanControls, scopeToken: string | null) {
  const router = useRouter();
  const { isPanning, startPan, updatePan, endPan } = pan;

  const [dragState, setDragState] = useState<DragState | null>(null);
  const [isPending, setIsPending] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const mapRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);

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
    if (e.button !== 0 || !scopeToken) return;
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
    if (e.button !== 0 || !scopeToken) return;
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

    if (!currentPosFt || hasCollision || !scopeToken) return;

    setActionError(null);
    setIsPending(true);
    try {
      const result = await updateShelterPlacement(scopeToken, shelter.id, currentPosFt.x, currentPosFt.y);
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
    if (!scopeToken) return;
    setActionError(null);
    setIsPending(true);
    try {
      const result = await clearShelterPlacement(scopeToken, shelterId);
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

  function handlePointerCancel() {
    updateTooltip(0, 0, null);
    setDragState(null);
    endPan();
  }

  return {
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
  };
}
