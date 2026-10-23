"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import SignatureCanvas from "react-signature-canvas";

interface SignaturePadProps {
  onSignatureChange: (dataUrl: string | null) => void;
  width?: number;
  height?: number;
  "aria-label"?: string;
  "aria-labelledby"?: string;
}

export function SignaturePad({ onSignatureChange, width = 500, height = 200, ...ariaProps }: SignaturePadProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const sigRef = useRef<SignatureCanvas | null>(null);
  const hasMountedRef = useRef(false);
  const [isEmpty, setIsEmpty] = useState(true);

  const syncCanvasSize = useCallback(
    (resetSignedValue: boolean) => {
      const signatureCanvas = sigRef.current;
      const container = containerRef.current;

      if (!signatureCanvas || !container || typeof window === "undefined") {
        return;
      }

      const measuredWidth = Math.floor(container.clientWidth);
      const displayWidth = measuredWidth > 0 ? measuredWidth : width;
      const devicePixelRatio = Math.max(window.devicePixelRatio || 1, 1);
      const canvas = signatureCanvas.getCanvas();
      const scaledWidth = Math.floor(displayWidth * devicePixelRatio);
      const scaledHeight = Math.floor(height * devicePixelRatio);

      if (canvas.width === scaledWidth && canvas.height === scaledHeight) {
        return;
      }

      const hadSignature = !signatureCanvas.isEmpty();
      const context = canvas.getContext("2d");

      if (!context) {
        return;
      }

      canvas.width = scaledWidth;
      canvas.height = scaledHeight;
      canvas.style.width = `${displayWidth}px`;
      canvas.style.height = `${height}px`;
      context.scale(devicePixelRatio, devicePixelRatio);
      signatureCanvas.clear();

      if (resetSignedValue && hadSignature) {
        setIsEmpty(true);
        onSignatureChange(null);
      }
    },
    [height, onSignatureChange, width],
  );

  useEffect(() => {
    syncCanvasSize(hasMountedRef.current);
    hasMountedRef.current = true;

    const container = containerRef.current;
    if (!container || typeof ResizeObserver === "undefined") {
      return;
    }

    const observer = new ResizeObserver(() => {
      syncCanvasSize(true);
    });

    observer.observe(container);
    return () => observer.disconnect();
  }, [syncCanvasSize]);

  const handleEnd = useCallback(() => {
    if (sigRef.current && !sigRef.current.isEmpty()) {
      setIsEmpty(false);
      onSignatureChange(sigRef.current.toDataURL("image/png"));
    }
  }, [onSignatureChange]);

  const handleClear = useCallback(() => {
    sigRef.current?.clear();
    setIsEmpty(true);
    onSignatureChange(null);
  }, [onSignatureChange]);

  return (
    <div className="space-y-2">
      <div ref={containerRef} className="overflow-hidden rounded-lg border-2 border-base-300 bg-white">
        <SignatureCanvas
          ref={sigRef}
          penColor="black"
          canvasProps={{
            width,
            height,
            className: "block w-full touch-none",
            style: { width: "100%", height: `${height}px` },
            "aria-label":
              ariaProps["aria-label"] ?? "Signature drawing area — draw your signature using mouse or touch",
            "aria-labelledby": ariaProps["aria-labelledby"],
          }}
          onEnd={handleEnd}
        />
      </div>
      <div className="flex items-center justify-between">
        <p className="text-base-content/50 text-xs">Draw your signature above</p>
        <button type="button" className="btn btn-ghost btn-xs" onClick={handleClear} disabled={isEmpty}>
          Clear
        </button>
      </div>
    </div>
  );
}
