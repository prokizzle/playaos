import { useCallback, useRef, useState } from "react";

const MIN_ZOOM = 1;
const MAX_ZOOM = 6;

function clampZoom(z: number) {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
}

interface PanState {
  startX: number;
  startY: number;
  startPanX: number;
  startPanY: number;
}

export function useMapInteraction() {
  const [zoom, setZoom] = useState(3);
  const [panX, setPanX] = useState(0);
  const [panY, setPanY] = useState(0);
  const [isPanning, setIsPanning] = useState(false);

  const panRef = useRef<PanState | null>(null);

  const transformStyle = `translate(${panX}px, ${panY}px)`;

  /** Scroll wheel → zoom anchored to cursor position */
  const handleWheel = useCallback(
    (e: React.WheelEvent) => {
      e.preventDefault();
      const delta = e.deltaY > 0 ? -0.5 : 0.5;
      const newZoom = clampZoom(zoom + delta);
      if (newZoom === zoom) return;

      const rect = e.currentTarget.getBoundingClientRect();
      const cursorX = e.clientX - rect.left;
      const cursorY = e.clientY - rect.top;

      // Keep the world point under the cursor fixed
      const newPanX = cursorX - (cursorX - panX) * (newZoom / zoom);
      const newPanY = cursorY - (cursorY - panY) * (newZoom / zoom);

      setPanX(newPanX);
      setPanY(newPanY);
      setZoom(newZoom);
    },
    [zoom, panX, panY],
  );

  /** Zoom buttons — anchor to viewport center */
  const zoomTo = useCallback(
    (newZoom: number, viewportWidth: number, viewportHeight: number) => {
      const clamped = clampZoom(newZoom);
      if (clamped === zoom) return;

      const centerX = viewportWidth / 2;
      const centerY = viewportHeight / 2;

      setPanX(centerX - (centerX - panX) * (clamped / zoom));
      setPanY(centerY - (centerY - panY) * (clamped / zoom));
      setZoom(clamped);
    },
    [zoom, panX, panY],
  );

  const startPan = useCallback(
    (clientX: number, clientY: number) => {
      panRef.current = {
        startX: clientX,
        startY: clientY,
        startPanX: panX,
        startPanY: panY,
      };
      setIsPanning(true);
    },
    [panX, panY],
  );

  const updatePan = useCallback((clientX: number, clientY: number) => {
    const pan = panRef.current;
    if (!pan) return;
    setPanX(pan.startPanX + (clientX - pan.startX));
    setPanY(pan.startPanY + (clientY - pan.startY));
  }, []);

  const endPan = useCallback(() => {
    panRef.current = null;
    setIsPanning(false);
  }, []);

  return {
    zoom,
    setZoom,
    transformStyle,
    isPanning,
    handleWheel,
    zoomTo,
    startPan,
    updatePan,
    endPan,
  };
}
