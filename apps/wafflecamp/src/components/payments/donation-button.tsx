"use client";

import type { JSX } from "react";
import { useCallback, useEffect, useRef, useState } from "react";

import { X } from "lucide-react";

import type { PlayaosBackend } from "@/lib/playaos/flag";

import { GivebutterWidget } from "./givebutter-widget";

interface DonationButtonProps {
  widgetId: string;
  /** Server-resolved `globalBackend()`, forwarded to {@link GivebutterWidget}. */
  backend: PlayaosBackend;
}

/**
 * Renders a "Make a Donation" button and an associated modal dialog that hosts a GivebutterWidget.
 *
 * The widget is mounted only after the dialog is opened. The primary button is disabled when `widgetId` is falsy.
 *
 * @param widgetId - The Givebutter widget identifier passed to the mounted GivebutterWidget
 * @returns The donation button and modal dialog JSX elements
 */
export const DonationButton = ({ widgetId, backend }: DonationButtonProps): JSX.Element => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [mounted, setMounted] = useState(false);
  const previousActiveElementRef = useRef<Element | null>(null);

  const open = useCallback(() => {
    if (dialogRef.current && !dialogRef.current.open) {
      setMounted(true);
      previousActiveElementRef.current = document.activeElement;
      dialogRef.current.showModal();
    }
  }, []);

  const close = useCallback(() => {
    dialogRef.current?.close();
  }, []);

  const handleDialogClose = useCallback(() => {
    setMounted(false);
    if (previousActiveElementRef.current instanceof HTMLElement) {
      previousActiveElementRef.current.focus();
    }
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !mounted) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        close();
        return;
      }

      if (e.key === "Tab") {
        const focusableElements = dialog.querySelectorAll(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        );
        const firstFocusable = focusableElements[0] as HTMLElement;
        const lastFocusable = focusableElements[focusableElements.length - 1] as HTMLElement;

        if (e.shiftKey && document.activeElement === firstFocusable) {
          e.preventDefault();
          lastFocusable?.focus();
        } else if (!e.shiftKey && document.activeElement === lastFocusable) {
          e.preventDefault();
          firstFocusable?.focus();
        }
      }
    };

    dialog.addEventListener("keydown", handleKeyDown);
    return () => dialog.removeEventListener("keydown", handleKeyDown);
  }, [mounted, close]);

  return (
    <>
      <button type="button" className="btn btn-outline btn-primary" onClick={open} disabled={!widgetId}>
        Make a Donation
      </button>

      <dialog
        ref={dialogRef}
        className="modal"
        aria-modal="true"
        aria-labelledby="donation-modal-title"
        onClose={handleDialogClose}
      >
        <div className="modal-box max-w-2xl p-0">
          <div className="flex items-center justify-between border-base-300 border-b px-4 py-3">
            <h3 className="font-semibold text-lg" id="donation-modal-title">
              Make a Donation
            </h3>
            <button type="button" className="btn btn-ghost btn-sm btn-square" onClick={close} aria-label="Close">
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
};
