"use client";

import { useCallback, useRef, useState } from "react";

import { Button } from "@playaos/ui-kit";
import { X } from "lucide-react";

import type { DuesTierInfo } from "@/lib/content";

import { GivebutterWidget } from "./givebutter-widget";

interface GivebutterCheckoutModalProps {
  widgetId: string;
  accountId: string | null;
  selectedTier: DuesTierInfo | null;
  /** Label for the CTA button. Defaults to "Pay Now". */
  buttonLabel?: string;
}

export function GivebutterCheckoutModal({
  widgetId,
  accountId,
  selectedTier,
  buttonLabel,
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
      <Button variant="primary" size="lg" className="w-full" onClick={open} disabled={!widgetId}>
        {label}
      </Button>

      <dialog ref={dialogRef} className="modal">
        <div className="modal-box max-w-lg p-0">
          <div className="flex items-center justify-between border-base-300 border-b px-4 py-3">
            <h3 className="font-semibold text-lg">Complete Payment</h3>
            <Button variant="ghost" size="sm" className="btn-circle" onClick={close} aria-label="Close">
              <X className="h-4 w-4" />
            </Button>
          </div>
          <div className="py-4">
            {mounted && <GivebutterWidget key={widgetId} widgetId={widgetId} accountId={accountId} />}
          </div>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button type="submit">close</button>
        </form>
      </dialog>
    </>
  );
}
