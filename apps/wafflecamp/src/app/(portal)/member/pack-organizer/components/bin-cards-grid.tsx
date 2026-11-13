import type { JSX } from "react";

import { Box, MoreVertical, Trash2 } from "lucide-react";

import { useShellHref } from "@/components/member/shell-scope";

import { formatItemCount } from "../pack-organizer.utils";
import type { BinWithCounts } from "../types/bin-with-counts";
import { TransportBadge } from "./transport-badge";

interface BinCardsGridProps {
  accountContainers?: boolean;
  bins: BinWithCounts[];
  isPending: boolean;
  onDeleteBin: (binId: string, binName: string) => void;
}

export const BinCardsGrid = ({
  bins,
  isPending,
  onDeleteBin,
  accountContainers = false,
}: BinCardsGridProps): JSX.Element => {
  // A bin's page reads the organizer in the shell's scope, so its link keeps that scope.
  const shellHref = useShellHref();
  if (bins.length === 0) {
    return (
      <div className="card bg-base-100 shadow">
        <div className="card-body text-center">
          <Box className="mx-auto h-12 w-12 text-base-content/30" />
          <p className="text-base-content/60">Create your first bin to start organizing</p>
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      {bins.map((bin) => (
        <div key={bin.id} className="card bg-base-100 shadow">
          <div className="card-body">
            <div className="flex items-center justify-between">
              <a href={shellHref(`/member/pack-organizer/${bin.id}`)} className="link link-hover font-semibold">
                {bin.name}
              </a>
              <details className="relative">
                <summary className="btn btn-ghost btn-xs list-none">
                  <MoreVertical className="h-4 w-4" />
                </summary>
                <ul className="menu absolute top-full right-0 z-10 w-40 rounded-box bg-base-100 shadow-lg">
                  <li>
                    <a href={shellHref(`/member/pack-organizer/${bin.id}`)}>Edit</a>
                  </li>
                  <li>
                    <button
                      type="button"
                      className="text-error"
                      disabled={isPending}
                      onClick={() => onDeleteBin(bin.id, bin.name)}
                    >
                      <Trash2 className="h-4 w-4" />
                      Delete
                    </button>
                  </li>
                </ul>
              </details>
            </div>
            <div className="flex items-center gap-2">
              {!accountContainers && <TransportBadge transportType={bin.transport_type} />}
              <span className="text-base-content/60 text-sm">{formatItemCount(bin.itemCount)}</span>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
};
