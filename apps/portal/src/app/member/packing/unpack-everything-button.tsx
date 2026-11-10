"use client";

import { useState, useTransition } from "react";

import type { Result } from "@playa-os/portal-infra/errors/result";
import { Button } from "@playaos/ui-kit";

export interface UnpackEverythingActions {
  unpackEverything: () => Promise<Result<{ unpacked: number; unplaced: number; year: number }>>;
}

/**
 * Confirmation copy for "Unpack everything for the next event". Packing status is per year and
 * shared by every event and camp that year (ADR-071), so the prompt names that reach.
 */
export function unpackConfirmMessage(year: number): string {
  return `Unpack everything for ${year}? Every packed item goes back to "have" and leaves its bag. This resets your ${year} packing for every event that year and in every camp you belong to. Need, nope, camp has and your notes stay as they are.`;
}

export function UnpackEverythingButton({ year, actions }: { year: number; actions: UnpackEverythingActions }) {
  const [isPending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);

  function handleClick() {
    if (!confirm(unpackConfirmMessage(year))) return;
    startTransition(async () => {
      const result = await actions.unpackEverything();
      setMessage(
        result.success
          ? `Unpacked ${result.data.unpacked} item${result.data.unpacked === 1 ? "" : "s"} for ${year}.`
          : result.error,
      );
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button type="button" variant="outline" size="sm" onClick={handleClick} disabled={isPending}>
        {isPending ? "Unpacking…" : "Unpack everything for the next event"}
      </Button>
      {message && (
        <p role="status" className="text-base-content/70 text-sm">
          {message}
        </p>
      )}
    </div>
  );
}
