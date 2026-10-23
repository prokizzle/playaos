"use client";

import { useEffect, useRef } from "react";

import { X } from "lucide-react";

import type { PlayaosBackend } from "@/lib/playaos/flag";

import { GivebutterWidget } from "./givebutter-widget";

interface PayDuesModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Server-resolved `globalBackend()`, forwarded to {@link GivebutterWidget}. */
  backend: PlayaosBackend;
}

export function PayDuesModal({ isOpen, onClose, backend }: PayDuesModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen) {
      dialog.showModal();
    } else {
      dialog.close();
    }
  }, [isOpen]);

  // Handle clicking outside the modal
  const handleBackdropClick = (e: React.MouseEvent<HTMLDialogElement>) => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const rect = dialog.getBoundingClientRect();
    const isInDialog =
      rect.top <= e.clientY &&
      e.clientY <= rect.top + rect.height &&
      rect.left <= e.clientX &&
      e.clientX <= rect.left + rect.width;

    if (!isInDialog) {
      onClose();
    }
  };

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: dialog handles Escape natively
    <dialog ref={dialogRef} className="modal" onClick={handleBackdropClick}>
      <div className="modal-box max-w-2xl">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="font-bold text-lg">Pay Camp Investment</h3>
          <button type="button" onClick={onClose} className="btn btn-circle btn-ghost btn-sm">
            <X className="h-4 w-4" />
          </button>
        </div>

        <GivebutterWidget widgetId="pd5yyj" backend={backend} />
      </div>
      <form method="dialog" className="modal-backdrop">
        <button type="button" onClick={onClose}>
          close
        </button>
      </form>
    </dialog>
  );
}
