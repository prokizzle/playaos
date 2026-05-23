"use client";

import { useEffect, useRef, useState } from "react";

import { cn } from "@playa-os/portal-ui/lib/utils";
import { Eraser, Pen, Type } from "lucide-react";
import SignaturePadLib from "signature_pad";

interface SignaturePadProps {
  onSignatureChange: (dataUrl: string | null, type: "drawn" | "typed") => void;
  signerName: string;
}

export function SignaturePad({ onSignatureChange, signerName }: SignaturePadProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const padRef = useRef<SignaturePadLib | null>(null);
  const onSignatureChangeRef = useRef(onSignatureChange);
  const [mode, setMode] = useState<"draw" | "type">("draw");
  const [typedName, setTypedName] = useState(signerName);
  const [isEmpty, setIsEmpty] = useState(true);

  // Keep the ref current without triggering re-initialization
  onSignatureChangeRef.current = onSignatureChange;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ratio = Math.max(window.devicePixelRatio || 1, 1);
    canvas.width = canvas.offsetWidth * ratio;
    canvas.height = canvas.offsetHeight * ratio;
    canvas.getContext("2d")?.scale(ratio, ratio);

    const pad = new SignaturePadLib(canvas, {
      backgroundColor: "rgb(255, 255, 255)",
      penColor: "rgb(0, 0, 0)",
    });

    pad.addEventListener("endStroke", () => {
      setIsEmpty(pad.isEmpty());
      onSignatureChangeRef.current(pad.toDataURL("image/png"), "drawn");
    });

    padRef.current = pad;

    return () => {
      pad.off();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleClear() {
    padRef.current?.clear();
    setIsEmpty(true);
    setTypedName(signerName);
    onSignatureChange(null, mode === "draw" ? "drawn" : "typed");
  }

  function handleTypeChange(name: string) {
    setTypedName(name);
    if (name.trim()) {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      // The init effect already called ctx.scale(ratio, ratio), so all drawing
      // must use CSS-pixel coordinates. Use offsetWidth/Height (CSS pixels) and
      // do NOT multiply font size by ratio — the transform handles DPI scaling.
      const cssW = canvas.offsetWidth;
      const cssH = canvas.offsetHeight;
      ctx.clearRect(0, 0, cssW, cssH);
      ctx.fillStyle = "rgb(255, 255, 255)";
      ctx.fillRect(0, 0, cssW, cssH);

      ctx.font = `italic 32px "Georgia", "Times New Roman", serif`;
      ctx.fillStyle = "rgb(0, 0, 50)";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(name, cssW / 2, cssH / 2);

      setIsEmpty(false);
      onSignatureChange(canvas.toDataURL("image/png"), "typed");
    } else {
      setIsEmpty(true);
      onSignatureChange(null, "typed");
    }
  }

  function handleModeSwitch(newMode: "draw" | "type") {
    setMode(newMode);
    handleClear();
    if (newMode === "draw") {
      padRef.current?.on();
    } else {
      padRef.current?.off();
      handleTypeChange(typedName);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <button
          type="button"
          className={cn("btn btn-sm", mode === "draw" ? "btn-primary" : "btn-ghost")}
          onClick={() => handleModeSwitch("draw")}
        >
          <Pen className="h-4 w-4" />
          Draw
        </button>
        <button
          type="button"
          className={cn("btn btn-sm", mode === "type" ? "btn-primary" : "btn-ghost")}
          onClick={() => handleModeSwitch("type")}
        >
          <Type className="h-4 w-4" />
          Type
        </button>
      </div>

      <div className="rounded-lg border-2 border-base-300 bg-white">
        <canvas ref={canvasRef} className={cn("h-32 w-full", mode === "type" && "pointer-events-none")} />
      </div>

      {mode === "type" && (
        <input
          type="text"
          className="input input-bordered w-full"
          placeholder="Type your full name"
          aria-label="Type your signature"
          value={typedName}
          onChange={(e) => handleTypeChange(e.target.value)}
        />
      )}

      <button type="button" className="btn btn-ghost btn-sm" onClick={handleClear} disabled={isEmpty}>
        <Eraser className="h-4 w-4" />
        Clear
      </button>
    </div>
  );
}
