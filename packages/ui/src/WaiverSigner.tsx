"use client";

import { useCallback, useRef, useState } from "react";

import { ActionButton } from "./ActionButton";

export interface WaiverSignerProps {
  waiverId: string;
  applicationId: string;
  signerName?: string;
  action: (payload: FormData) => void | Promise<void>;
  penColor?: string;
  penWidth?: number;
  onSuccess?: () => void;
  onError?: (reason: string) => void;
}

const CANVAS_WIDTH = 500;
const CANVAS_HEIGHT = 150;

/**
 * Canvas-based signature capture for waiver signing.
 *
 * Draws on a `<canvas>` element via pointer events, encodes as PNG
 * base64 data URL, and submits via the provided server action through
 * ActionButton.
 */
export function WaiverSigner({
  waiverId,
  applicationId,
  signerName,
  action,
  penColor = "#000",
  penWidth = 2,
  onSuccess,
  onError,
}: WaiverSignerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [hasSignature, setHasSignature] = useState(false);

  const getCanvas = useCallback(() => canvasRef.current, []);
  const getCtx = useCallback(() => getCanvas()?.getContext("2d"), [getCanvas]);

  const startDraw = useCallback(
    (e: React.PointerEvent) => {
      const ctx = getCtx();
      if (!ctx) return;
      ctx.beginPath();
      ctx.moveTo(e.nativeEvent.offsetX, e.nativeEvent.offsetY);
      setIsDrawing(true);
      setHasSignature(true);
    },
    [getCtx],
  );

  const draw = useCallback(
    (e: React.PointerEvent) => {
      if (!isDrawing) return;
      const ctx = getCtx();
      if (!ctx) return;
      ctx.strokeStyle = penColor;
      ctx.lineWidth = penWidth;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.lineTo(e.nativeEvent.offsetX, e.nativeEvent.offsetY);
      ctx.stroke();
    },
    [isDrawing, penColor, penWidth, getCtx],
  );

  const endDraw = useCallback(() => setIsDrawing(false), []);

  const clear = useCallback(() => {
    const canvas = getCanvas();
    const ctx = getCtx();
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasSignature(false);
  }, [getCanvas, getCtx]);

  const buildFormData = useCallback((): FormData => {
    const canvas = getCanvas();
    const signatureData = canvas?.toDataURL("image/png") ?? "";
    const fd = new FormData();
    fd.set("waiverId", waiverId);
    fd.set("applicationId", applicationId);
    fd.set("signatureImageData", signatureData);
    if (signerName) fd.set("signerName", signerName);
    return fd;
  }, [getCanvas, waiverId, applicationId, signerName]);

  // Wrap action to build FormData from canvas state
  const signAction = useCallback(
    async (_formData: FormData) => {
      const fd = buildFormData();
      await action(fd);
    },
    [action, buildFormData],
  );

  return (
    <div>
      <canvas
        ref={canvasRef}
        width={CANVAS_WIDTH}
        height={CANVAS_HEIGHT}
        onPointerDown={startDraw}
        onPointerMove={draw}
        onPointerUp={endDraw}
        onPointerLeave={endDraw}
        style={{ border: "1px solid #d1d5db", borderRadius: "0.5rem", cursor: "crosshair", touchAction: "none" }}
        aria-label="Signature canvas"
      />

      <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.5rem" }}>
        <ActionButton
          action={signAction}
          variant="primary"
          onSuccess={onSuccess}
          onError={onError}
          disabled={!hasSignature}
        >
          {({ pending }) => (pending ? "Signing…" : "Sign")}
        </ActionButton>
        <ActionButton action={async () => clear()} variant="ghost" disabled={!hasSignature}>
          {() => "Clear"}
        </ActionButton>
      </div>
    </div>
  );
}
