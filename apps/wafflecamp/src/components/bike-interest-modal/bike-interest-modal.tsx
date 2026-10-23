"use client";

import { useEffect, useId, useRef, useState } from "react";

import { usePathname, useRouter } from "next/navigation";

import { BikeInterestForm, type BikeInterestFormActions } from "@/app/(portal)/member/bike-interest/bike-interest-form";

interface BikeInterestModalProps {
  isOpen: boolean;
  initial: { wants_bike_rental: boolean | null; bike_type_preference: string | null } | null;
  actions: BikeInterestFormActions;
}

export function BikeInterestModal({ isOpen, initial, actions }: BikeInterestModalProps) {
  const [dismissedLocally, setDismissedLocally] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const headingId = useId();
  const pathname = usePathname();
  const router = useRouter();
  const visible = isOpen && !dismissedLocally;

  useEffect(() => {
    if (!pathname) return;
    setDismissedLocally(false);
  }, [pathname]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (visible && !dialog.open) {
      restoreFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      dialog.showModal();
    } else if (!visible && dialog.open) {
      dialog.close();
      restoreFocusRef.current?.focus();
    }
  }, [visible]);

  if (!visible) return null;

  const dismiss = () => {
    // Close the dialog before unmounting so the native dialog backdrop is
    // torn down cleanly. Without this, `dismissedLocally` short-circuits the
    // render to null and the useEffect cleanup never runs, leaving a stale
    // backdrop in browsers that implement <dialog> natively.
    dialogRef.current?.close();
    setDismissedLocally(true);
    restoreFocusRef.current?.focus();
  };

  const handleSaved = () => {
    dismiss();
    router.refresh();
  };

  const handleClose = () => {
    // Native close (Escape, form method="dialog", or programmatic) — keep
    // dismissedLocally in sync so the component unmounts cleanly.
    if (!dismissedLocally) {
      setDismissedLocally(true);
      restoreFocusRef.current?.focus();
    }
  };

  return (
    <dialog ref={dialogRef} className="modal" aria-modal="true" aria-labelledby={headingId} onClose={handleClose}>
      <div className="modal-box">
        <h3 id={headingId} className="mb-3 font-semibold text-lg">
          Quick question about bikes
        </h3>
        <p className="mb-4 text-base-content/70 text-sm">
          We're planning the bike fleet for this year. Will you want a camp bike when you arrive?
        </p>
        <BikeInterestForm initial={initial} actions={actions} onSuccess={handleSaved} />
        <div className="modal-action">
          <button type="button" className="btn btn-ghost btn-sm" onClick={dismiss}>
            Not now
          </button>
        </div>
      </div>
      {/* DaisyUI backdrop pattern: clicking outside submits the form which
          natively closes the dialog, firing the onClose handler above. */}
      <form method="dialog" className="modal-backdrop">
        <button type="submit" aria-label="Close">
          close
        </button>
      </form>
    </dialog>
  );
}
