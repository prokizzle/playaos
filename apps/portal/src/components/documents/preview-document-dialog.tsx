"use client";

import { useEffect, useRef } from "react";

import type { WaiverVars } from "@playa-os/portal-data/waivers/interpolate";
import type { WaiverContent } from "@playa-os/portal-data/waivers/types";
import { Button } from "@playaos/ui-kit";

import { WaiverRenderer } from "./waiver-renderer";

interface PreviewDocumentDialogProps {
  name: string;
  content: WaiverContent;
  vars?: WaiverVars;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Read-only preview of a section-based document. Uses a native <dialog> via
 * showModal() (focus trap, Escape-to-close, aria-modal) — matching
 * SignDocumentDialog — rather than a bare daisyui `.modal` div.
 */
export function PreviewDocumentDialog({ name, content, vars, open, onOpenChange }: PreviewDocumentDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog ref={dialogRef} className="modal" aria-label={`Preview: ${name}`} onClose={() => onOpenChange(false)}>
      <div className="modal-box max-w-2xl">
        <h3 className="font-bold text-lg">{name}</h3>
        <section
          className="mt-4 max-h-[70vh] overflow-y-auto rounded-lg border border-base-300 p-4"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need focus to scroll the trapped modal content.
          tabIndex={0}
          aria-label={`${name} content`}
        >
          <WaiverRenderer content={content} vars={vars} />
        </section>
        <div className="modal-action">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </div>
      </div>
      <form method="dialog" className="modal-backdrop">
        <button type="submit">close</button>
      </form>
    </dialog>
  );
}
