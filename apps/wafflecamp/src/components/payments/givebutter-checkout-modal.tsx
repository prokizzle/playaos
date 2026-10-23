"use client";

import { useCallback, useRef, useState } from "react";

import { X } from "lucide-react";

import type { DuesTierInfo } from "@/lib/content";
import type { PlayaosBackend } from "@/lib/playaos/flag";

import { GivebutterWidget } from "./givebutter-widget";

interface GivebutterCheckoutModalProps {
  widgetId: string;
  selectedTier: DuesTierInfo | null;
  /** Label for the CTA button. Defaults to "Pay Now". */
  buttonLabel?: string;
  /** Server-resolved `globalBackend()`, forwarded to {@link GivebutterWidget}. */
  backend: PlayaosBackend;
}

export function GivebutterCheckoutModal({
  widgetId,
  selectedTier,
  buttonLabel,
  backend,
}: GivebutterCheckoutModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [mounted, setMounted] = useState(false);

  const open = useCallback(() => {
    setMounted(true);
    dialogRef.current?.showModal();
  }, []);

  const close = useCallback(() => {
    dialogRef.current?.close();
  }, []);

  const label =
    buttonLabel ||
    (selectedTier ? `Pay $${selectedTier.amount.toLocaleString()} — ${selectedTier.name} Tier` : "Pay Now");

  return (
    <>
      <button type="button" className="btn btn-primary btn-lg w-full" onClick={open} disabled={!widgetId}>
        {label}
      </button>

      <dialog ref={dialogRef} className="modal">
        <div className="modal-box max-w-lg p-0">
          <div className="flex items-center justify-between border-base-300 border-b px-4 py-3">
            <h3 className="font-semibold text-lg">Complete Payment</h3>
            <button type="button" className="btn btn-circle btn-ghost btn-sm" onClick={close} aria-label="Close">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="py-4">
            {mounted && <GivebutterWidget key={widgetId} widgetId={widgetId} backend={backend} />}
          </div>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button type="submit">close</button>
        </form>
      </dialog>
    </>
  );
}
