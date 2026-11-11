"use client";

import { useCallback, useRef, useState } from "react";

import type { ApiClientError } from "@playaos/api-client";

import { useActiveWaiver } from "../hooks/use-active-waiver.js";
import { useSignWaiver } from "../hooks/use-sign-waiver.js";
import { WaiverRenderer } from "./waiver-renderer.js";

interface WaiverSignatureProps {
  orgId: string;
  applicationId: string;
  accessToken?: string;
  /** Required without an accessToken: pass the `signingToken` from the application submit response. */
  signingToken?: string;
  signerName: string;
  /** The event the application is for; required when the camp has several events that year. */
  eventId?: string;
  onSigned: (signatureId: string) => void;
  onCancel?: () => void;
}

/**
 * Standalone waiver-signature flow for external camps.
 *
 * Fetches the active waiver via `useActiveWaiver`, renders its content,
 * captures a drawn signature on an HTML canvas, and submits via
 * `useSignWaiver`. Intended as a drop-in final step for embedded
 * application flows (e.g., after <ApplicationForm>): pass the submit
 * response's `applicationId` and `signingToken`, or an `accessToken` for a
 * signed-in member.
 *
 * The flow is keyed by `eventId`: switching events starts a fresh signature, so a drawing made
 * for one event's waiver can never be submitted for another's.
 */
export function WaiverSignature(props: WaiverSignatureProps) {
  return <WaiverSignatureFlow key={props.eventId ?? ""} {...props} />;
}

function WaiverSignatureFlow({
  orgId,
  applicationId,
  accessToken,
  signingToken,
  signerName,
  eventId,
  onSigned,
  onCancel,
}: WaiverSignatureProps) {
  const { data: waiver, isLoading, error: loadError } = useActiveWaiver(orgId, { eventId });
  const signMutation = useSignWaiver({ accessToken, signingToken });

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [hasStrokes, setHasStrokes] = useState(false);

  const today = new Date().toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  const clearCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasStrokes(false);
  }, []);

  const startDrawing = useCallback((e: React.MouseEvent | React.TouchEvent) => {
    setIsDrawing(true);
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    const x = "touches" in e ? e.touches[0].clientX - rect.left : e.clientX - rect.left;
    const y = "touches" in e ? e.touches[0].clientY - rect.top : e.clientY - rect.top;
    ctx.beginPath();
    ctx.moveTo(x, y);
    setHasStrokes(true);
  }, []);

  const draw = useCallback(
    (e: React.MouseEvent | React.TouchEvent) => {
      if (!isDrawing) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const rect = canvas.getBoundingClientRect();
      const x = "touches" in e ? e.touches[0].clientX - rect.left : e.clientX - rect.left;
      const y = "touches" in e ? e.touches[0].clientY - rect.top : e.clientY - rect.top;
      ctx.lineTo(x, y);
      ctx.strokeStyle = "#000";
      ctx.lineWidth = 2;
      ctx.lineCap = "round";
      ctx.stroke();
    },
    [isDrawing],
  );

  const stopDrawing = useCallback(() => {
    setIsDrawing(false);
  }, []);

  const handleSign = useCallback(async () => {
    const canvas = canvasRef.current;
    if (!canvas || !waiver) return;
    const dataUrl = canvas.toDataURL("image/png");
    const result = await signMutation.mutateAsync({
      waiverId: waiver.id,
      applicationId,
      signerName,
      signatureImageData: dataUrl,
    });
    onSigned(result.signatureId);
  }, [waiver, applicationId, signerName, signMutation, onSigned]);

  if (isLoading) {
    return (
      <div className="playaos-ws playaos-ws--loading">
        <p className="playaos-ws__loading-text">Loading waiver...</p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="playaos-ws playaos-ws--error">
        <p className="playaos-ws__error-text">Failed to load waiver. Please try again.</p>
      </div>
    );
  }

  if (!waiver) {
    return (
      <div className="playaos-ws playaos-ws--error">
        <p className="playaos-ws__error-text">No active waiver found for this camp.</p>
      </div>
    );
  }

  return (
    <div className="playaos-ws">
      <WaiverRenderer content={waiver.content} />

      <div className="playaos-ws__signer-info">
        <p>
          <strong>{signerName}</strong>
        </p>
        <p>{today}</p>
      </div>

      <div className="playaos-ws__signature-area">
        <p className="playaos-ws__signature-label">Sign above</p>
        <canvas
          ref={canvasRef}
          width={400}
          height={150}
          className="playaos-ws__canvas"
          onMouseDown={startDrawing}
          onMouseMove={draw}
          onMouseUp={stopDrawing}
          onMouseLeave={stopDrawing}
          onTouchStart={startDrawing}
          onTouchMove={draw}
          onTouchEnd={stopDrawing}
        />
        <button type="button" className="playaos-ws__clear-btn" onClick={clearCanvas}>
          Clear
        </button>
      </div>

      {signMutation.isError && (
        <p className="playaos-ws__error-text">
          {(signMutation.error as ApiClientError)?.message ?? "Failed to submit signature. Please try again."}
        </p>
      )}

      <div className="playaos-ws__actions">
        <button
          type="button"
          className="playaos-ws__sign-btn"
          disabled={!hasStrokes || signMutation.isPending}
          onClick={handleSign}
        >
          {signMutation.isPending ? "Signing..." : "Sign Waiver"}
        </button>
        {onCancel && (
          <button type="button" className="playaos-ws__cancel-btn" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}
