"use client";

import { type JSX, useState, useTransition } from "react";

import type { Result } from "@playa-os/portal-infra/errors/result";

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
      <button tabIndex={0} type="button" className="btn btn-sm btn-outline" disabled={isPending}>
        {isPending ? "Returning…" : "Return"}
      </button>
      <ul className="dropdown-content menu z-10 w-44 rounded-box border border-base-300 bg-base-100 p-1 shadow">
        <li>
          <button type="button" onClick={() => handleReturn("refunded")} disabled={isPending}>
            Refund deposit
          </button>
        </li>
        <li>
          <button
            type="button"
            onClick={() => handleReturn("forfeited")}
            disabled={isPending}
            className="btn btn-error btn-ghost btn-sm w-full justify-start"
          >
            Forfeit deposit
          </button>
        </li>
      </ul>
      {error && <p className="mt-1 text-error text-xs">{error}</p>}
    </div>
  );
}
