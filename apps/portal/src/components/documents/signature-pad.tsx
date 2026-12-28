"use client";

import { SignaturePad as SignablePad } from "@prokizzle/signable/react";
import { Eraser, Pen, Type } from "lucide-react";

interface SignaturePadProps {
  onSignatureChange: (dataUrl: string | null, type: "drawn" | "typed") => void;
  signerName: string;
}

const BUTTON = "btn btn-sm gap-2 btn-ghost data-[active]:btn-primary";

/** @prokizzle/signable's SignaturePad (ADR-140) with PlayaOS styling. */
export function SignaturePad({ onSignatureChange, signerName }: SignaturePadProps) {
  return (
    <SignablePad
      defaultName={signerName}
      penColor="rgb(0, 0, 0)"
      onChange={(signature) => onSignatureChange(signature?.dataUrl ?? null, signature?.type ?? "drawn")}
      labels={{
        draw: (
          <>
            <Pen className="h-4 w-4" />
            Draw
          </>
        ),
        type: (
          <>
            <Type className="h-4 w-4" />
            Type
          </>
        ),
        clear: (
          <>
            <Eraser className="h-4 w-4" />
            Clear
          </>
        ),
      }}
      classNames={{
        root: "space-y-3",
        modes: "flex gap-2",
        modeButton: BUTTON,
        canvasWrapper: "rounded-lg border-2 border-base-300 bg-white",
        canvas: "h-32 w-full",
        input: "input input-bordered w-full",
        clearButton: "btn btn-sm btn-ghost gap-2",
      }}
    />
  );
}
