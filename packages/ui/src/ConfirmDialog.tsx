"use client";

import { forwardRef, type ReactNode, useImperativeHandle, useRef } from "react";

import { Button } from "./Button";

export interface ConfirmDialogProps {
  id: string;
  message: string;
  onConfirm: () => void;
  /** Override the confirm button label */
  confirmLabel?: string;
  /** Override the cancel button label */
  cancelLabel?: string;
  /** Extra content rendered above the buttons */
  children?: ReactNode;
}

/**
 * Shared confirm dialog primitive. Wraps a native `<dialog>` with
 * Cancel/Confirm buttons. The caller controls the dialog via `ref`
 * (call `showModal()`/`close()` directly).
 */
export const ConfirmDialog = forwardRef<HTMLDialogElement, ConfirmDialogProps>(function ConfirmDialog(
  { id, message, onConfirm, confirmLabel = "Confirm", cancelLabel = "Cancel", children },
  ref,
) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  // biome-ignore lint/style/noNonNullAssertion: standard useImperativeHandle pattern
  useImperativeHandle(ref, () => dialogRef.current!, []);

  return (
    <dialog ref={dialogRef} id={`${id}-confirm`}>
      <form method="dialog">
        <p>{message}</p>
        {children}
        <div>
          <Button type="button" variant="ghost" size="sm" onClick={() => dialogRef.current?.close()}>
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => {
              dialogRef.current?.close();
              onConfirm();
            }}
          >
            {confirmLabel}
          </Button>
        </div>
      </form>
    </dialog>
  );
});
