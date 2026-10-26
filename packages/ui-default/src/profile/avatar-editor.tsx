"use client";

import { useEffect, useId, useRef } from "react";

import {
  type AvatarCropperRenderer,
  type AvatarEditorOptions,
  useAvatarEditor,
  validateMemberPhoto,
} from "@playaos/ui";

export interface MemberAvatarEditorProps extends AvatarEditorOptions {
  renderCropper: AvatarCropperRenderer;
  focusFallback?: () => HTMLElement | null;
  copy?: Partial<{
    title: string;
    zoom: string;
    cancel: string;
    save: string;
    saving: string;
    loading: string;
    retry: string;
  }>;
}

export function MemberAvatarEditor(props: MemberAvatarEditorProps) {
  const state = useAvatarEditor(props);
  const titleId = useId();
  const zoomId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const latestDismiss = useRef(state.dismiss);
  latestDismiss.current = state.dismiss;
  const fallback = useRef(props.focusFallback);
  fallback.current = props.focusFallback;
  const active = props.open && (!!props.image || !!props.loadImage);
  const copy = {
    title: "Edit Photo",
    zoom: "Zoom",
    cancel: "Cancel",
    save: "Save Photo",
    saving: "Saving…",
    loading: "Loading original photo…",
    retry: "Retry loading photo",
    ...props.copy,
  };

  useEffect(() => {
    if (!active) return;
    const trigger =
      document.activeElement instanceof HTMLElement && document.activeElement !== document.body
        ? document.activeElement
        : null;
    const modal = dialog.current;
    const controls = () =>
      Array.from(
        modal?.querySelectorAll<HTMLElement>(
          "input:not([type=hidden]):not(:disabled), button:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]",
        ) ?? [],
      ).filter((element) => {
        const style = window.getComputedStyle(element);
        return element.tabIndex >= 0 && !element.hidden && style.display !== "none" && style.visibility !== "hidden";
      });
    controls()[0]?.focus();
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        latestDismiss.current();
      }
      if (event.key !== "Tab") return;
      const available = controls();
      const first = available[0];
      const last = available.at(-1);
      if (!first || !last) {
        event.preventDefault();
        modal?.focus();
      } else if (!modal?.contains(document.activeElement)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", handleKey, true);
    return () => {
      document.removeEventListener("keydown", handleKey, true);
      if (trigger?.isConnected) trigger.focus();
      else fallback.current?.()?.focus();
    };
  }, [active]);

  if (!active) return null;
  const sourceError = state.image instanceof File ? validateMemberPhoto(state.image, true) : null;
  const error = sourceError || state.error;

  return (
    <dialog
      ref={dialog}
      open
      tabIndex={-1}
      aria-modal="true"
      aria-labelledby={titleId}
      className="modal modal-open"
      onCancel={(event) => {
        event.preventDefault();
        state.dismiss();
      }}
    >
      <div className="modal-box flex flex-col items-center gap-4">
        <h3 id={titleId} className="font-bold text-lg">
          {copy.title}
        </h3>
        <div className="flex w-full justify-center">
          {state.loading && <p role="status">{copy.loading}</p>}
          {!sourceError &&
            state.image &&
            props.renderCropper({
              image: state.image,
              zoom: state.zoom,
              onReady: state.onReady,
              onError: state.onError,
            })}
        </div>
        <div className="w-full">
          <label htmlFor={zoomId} className="label">
            <span className="label-text">{copy.zoom}</span>
          </label>
          <input
            id={zoomId}
            type="range"
            min={1}
            max={3}
            step={0.01}
            value={state.zoom}
            disabled={state.saving || !state.cropReady}
            onChange={(event) => state.setZoom(Number(event.target.value))}
            className="range range-sm w-full"
          />
        </div>
        {error && (
          <p role="alert" className="text-error text-sm">
            {error}
          </p>
        )}
        {state.loadFailed && (
          <button type="button" className="btn btn-outline" onClick={state.retryLoad} disabled={state.saving}>
            {copy.retry}
          </button>
        )}
        <div className="modal-action w-full justify-center gap-2">
          <button type="button" className="btn btn-ghost" onClick={state.dismiss} disabled={state.saving}>
            {copy.cancel}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void state.save()}
            disabled={state.saving || !!sourceError || !state.cropReady}
          >
            {state.saving ? <span role="status">{copy.saving}</span> : copy.save}
          </button>
        </div>
      </div>
      <button
        type="button"
        className="modal-backdrop"
        aria-label="Close"
        onClick={state.dismiss}
        disabled={state.saving}
      />
    </dialog>
  );
}
