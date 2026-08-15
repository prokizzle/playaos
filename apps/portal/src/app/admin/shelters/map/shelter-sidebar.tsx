import { Move } from "lucide-react";

import type { ShelterSize } from "./shelter-map-constants";
import { SHELTER_SIZES, type Shelter } from "./shelter-map-constants";

interface ShelterSidebarProps {
  unplacedShelters: Shelter[];
  getShelterSize: (shelter: Shelter) => ShelterSize;
  onShelterPointerDown: (e: React.PointerEvent, shelter: Shelter) => void;
}

/** Sidebar listing unplaced shelters (drag source) plus the shelter-type color legend. */
export function ShelterSidebar({ unplacedShelters, getShelterSize, onShelterPointerDown }: ShelterSidebarProps) {
  return (
    <div className="w-64 shrink-0 print:hidden">
      <div className="card bg-base-100 shadow">
        <div className="card-body p-4">
          <h3 className="font-semibold">Unplaced Shelters</h3>
          <p className="mb-2 text-base-content/60 text-xs">Drag shelters onto the map</p>
          <div className="max-h-96 space-y-2 overflow-y-auto">
            {unplacedShelters.map((shelter) => {
              const size = getShelterSize(shelter);
              return (
                <div
                  key={shelter.id}
                  onPointerDown={(e) => onShelterPointerDown(e, shelter)}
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
  );
}
