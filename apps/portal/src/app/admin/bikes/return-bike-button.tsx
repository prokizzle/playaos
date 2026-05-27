"use client";

import { type JSX, useState, useTransition } from "react";

import type { Result } from "@playa-os/portal-infra/errors/result";
import { Button } from "@playaos/ui-kit";

type ReturnBikeAction = (rentalId: string, depositStatus: "refunded" | "forfeited") => Promise<Result<void>>;

interface ReturnBikeButtonActions {
  returnBike: ReturnBikeAction;
}

interface ReturnBikeButtonProps {
  rentalId: string;
  actions: ReturnBikeButtonActions;
}

export function ReturnBikeButton({ rentalId, actions }: ReturnBikeButtonProps): JSX.Element {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function handleReturn(depositStatus: "refunded" | "forfeited") {
    startTransition(async () => {
      setError(null);
      try {
        const result = await actions.returnBike(rentalId, depositStatus);
        if (!result.success) {
          setError(result.error ?? "Failed to return bike");
        }
      } catch {
        setError("Failed to return bike");
      }
    });
  }

  return (
    <div className="dropdown dropdown-end">
      <Button variant="outline" size="sm" loading={isPending} tabIndex={0}>
        {isPending ? "Returning…" : "Return"}
      </Button>
      <ul className="dropdown-content menu z-10 w-44 rounded-box border border-base-300 bg-base-100 p-1 shadow">
        <li>
          <button type="button" onClick={() => handleReturn("refunded")} disabled={isPending}>
            Refund deposit
          </button>
        </li>
        <li>
          <Button
            variant="error"
            size="sm"
            className="w-full justify-start"
            loading={isPending}
            onClick={() => handleReturn("forfeited")}
          >
            Forfeit deposit
          </Button>
        </li>
      </ul>
      {error && <p className="mt-1 text-error text-xs">{error}</p>}
    </div>
  );
}
