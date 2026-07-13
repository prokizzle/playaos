"use client";

import { useEffect, useRef } from "react";

import { Button } from "@playaos/ui-kit";
import { X } from "lucide-react";

import { GivebutterWidget } from "./givebutter-widget";

interface PayDuesModalProps {
  isOpen: boolean;
  onClose: () => void;
  accountId: string | null;
}

export function PayDuesModal({ isOpen, onClose, accountId }: PayDuesModalProps) {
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
          <h3 className="font-bold text-lg">Pay Camp Dues</h3>
          <Button variant="ghost" size="sm" className="btn-circle" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        <GivebutterWidget widgetId="pd5yyj" accountId={accountId} />
      </div>
      <form method="dialog" className="modal-backdrop">
        <button type="button" onClick={onClose}>
          close
        </button>
      </form>
    </dialog>
  );
}
