import { Button } from "@playaos/ui-kit";
import { Printer, ZoomIn, ZoomOut } from "lucide-react";

import { CAMP_HEIGHT_FT, CAMP_WIDTH_FT, GRID_SIZE_FT } from "./shelter-map-constants";

interface ShelterMapControlsProps {
  zoom: number;
  onZoomOut: () => void;
  onZoomIn: () => void;
  onPrint: () => void;
}

/** Zoom in/out, print, and the camp-dimensions/grid-size readout above the map. */
export function ShelterMapControls({ zoom, onZoomOut, onZoomIn, onPrint }: ShelterMapControlsProps) {
  return (
    <div className="mb-4 flex items-center gap-4 print:hidden">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="sm" onClick={onZoomOut} aria-label="Zoom out">
          <ZoomOut className="h-4 w-4" aria-hidden="true" />
        </Button>
        <span className="w-16 text-center text-sm">{zoom}x</span>
        <Button variant="ghost" size="sm" onClick={onZoomIn} aria-label="Zoom in">
          <ZoomIn className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>
      <Button variant="outline" size="sm" onClick={onPrint} aria-label="Print map">
        <Printer className="mr-2 h-4 w-4" aria-hidden="true" />
        Print Map
      </Button>
      <div className="text-base-content/60 text-sm">
        {CAMP_WIDTH_FT}' x {CAMP_HEIGHT_FT}' | Grid: {GRID_SIZE_FT}' squares
      </div>
    </div>
  );
}
