"use client";

import { useState } from "react";

import type { Result } from "@playa-os/portal-infra/errors";
import { Button } from "@playaos/ui-kit";
import { Check, X } from "lucide-react";

interface PendingInviteCardProps {
  assignmentId: string;
  shelterName: string;
  shelterType: string;
  ownerName: string;
  respond: (assignmentId: string, accept: boolean) => Promise<Result<void>>;
}

const shelterTypeLabels: Record<string, string> = {
  rv: "RV/Trailer",
  tent: "Tent",
  shiftpod: "Shiftpod",
  hexayurt: "Hexayurt",
  car: "Car",
  truck: "Truck",
  van: "Van",
  other: "Other",
};

export function PendingInviteCard({
  assignmentId,
  shelterName,
  shelterType,
  ownerName,
  respond,
}: PendingInviteCardProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [responded, setResponded] = useState(false);

  async function handleRespond(accept: boolean) {
    setLoading(true);
    setError(null);
    const result = await respond(assignmentId, accept);
    if (result.success) {
      setResponded(true);
    } else {
      setError(result.error);
    }
    setLoading(false);
  }

  if (responded) return null;

  return (
    <div className="card bg-base-100 shadow-sm">
      <div className="card-body flex-row items-center justify-between py-4">
        <div>
          <p className="font-medium">
            {shelterName}
            <span className="badge badge-outline badge-sm ml-2">{shelterTypeLabels[shelterType] || shelterType}</span>
          </p>
          <p className="text-base-content/60 text-sm">Invited by {ownerName}</p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="success"
            size="sm"
            className="gap-1"
            onClick={() => handleRespond(true)}
            loading={loading}
            loadingLabel="Accepting..."
          >
            <Check className="h-3.5 w-3.5" />
            Accept
          </Button>
          <Button variant="ghost" size="sm" className="gap-1" onClick={() => handleRespond(false)} disabled={loading}>
            <X className="h-3.5 w-3.5" />
            Decline
          </Button>
        </div>
      </div>
      {error && <p className="px-4 pb-3 text-error text-sm">{error}</p>}
    </div>
  );
}
