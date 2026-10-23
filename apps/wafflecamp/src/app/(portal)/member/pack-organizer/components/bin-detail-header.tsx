import type { JSX } from "react";

import { Trash2 } from "lucide-react";

import { formatItemCount } from "../pack-organizer.utils";
import { TransportBadge } from "./transport-badge";

interface BinDetailHeaderProps {
  accountContainers?: boolean;
  transportType: string;
  assignedItemCount: number;
  isPending: boolean;
  onDelete: () => void;
}

export const BinDetailHeader = ({
  accountContainers = false,
  transportType,
  assignedItemCount,
  isPending,
  onDelete,
}: BinDetailHeaderProps): JSX.Element => (
  <div className="flex items-center gap-3">
    {!accountContainers && <TransportBadge transportType={transportType} size="md" />}
    <span className="text-base-content/60 text-sm">{formatItemCount(assignedItemCount)}</span>
    <button type="button" className="btn btn-ghost btn-xs ml-auto text-error" onClick={onDelete} disabled={isPending}>
      <Trash2 className="h-3 w-3" />
      Delete Bin
    </button>
  </div>
);
