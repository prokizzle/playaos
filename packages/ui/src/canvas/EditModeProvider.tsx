"use client";

import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

import type { Block, BlockPatch, Path } from "./block-registry";

export type EditMode = "live" | "preview" | "edit";

export interface EditModeContextValue {
  readonly mode: EditMode;
  /** The current blocks array. Always defined; empty in `live`/`preview`
   *  if the consumer didn't pass `initialBlocks`. */
  readonly blocks: ReadonlyArray<Block>;
  /** Apply a patch. No-op outside `edit` mode. */
  readonly dispatch: (patch: BlockPatch) => void;
}

const EditModeContext = createContext<EditModeContextValue | null>(null);

export function useEditMode(): EditModeContextValue {
  const ctx = useContext(EditModeContext);
  if (!ctx) {
    throw new Error("useEditMode must be used inside an <EditModeProvider>.");
  }
  return ctx;
}

/**
 * Variant of `useEditMode` that returns `null` outside the provider
 * instead of throwing. Internal — used by `<Canvas>` so it can render
 * standalone (no provider) in pure-live contexts and still pick up
 * provider state when wrapped.
 */
export function useEditModeOrNull(): EditModeContextValue | null {
  return useContext(EditModeContext);
}

export interface EditModeProviderProps {
  /** Initial mode. Defaults to `"live"`. */
  readonly initialMode?: EditMode;
  /** Initial blocks for the canvas. Defaults to `[]` so consumers
   *  rendering an empty page (e.g. a brand-new draft) don't have to
   *  pass anything. */
  readonly initialBlocks?: ReadonlyArray<Block>;
  /** Fires after the debounce window with the full coalesced state.
   *  Only called while `mode === "edit"`. The `signal` aborts when a
   *  newer save supersedes this one (rapid edits) or when the provider
   *  unmounts — implementations doing network writes should pass it to
   *  `fetch({ signal })` so a stale save can't overwrite a fresher one. */
  readonly onSave?: (blocks: ReadonlyArray<Block>, signal: AbortSignal) => void | Promise<void>;
  /** Debounce window for `onSave`. Defaults to 600ms. */
  readonly saveDebounceMs?: number;
  readonly children: ReactNode;
}

/**
 * Set a value at `path` on `obj`, returning a new object with the change.
 * Mirrors `lodash.set` for the read path: numeric segments index arrays,
 * string segments index objects. Empty path replaces the root.
 *
 * Returns the same reference as `obj` when the resolved value at `path`
 * is already `Object.is`-equal to `value` — this is what makes the
 * dispatch early-return for no-op patches actually fire (a patch that
 * sets a string field to its current value should not trigger a save).
 */
function setIn<T>(obj: T, path: Path, value: unknown): T {
  if (path.length === 0) {
    return Object.is(obj, value) ? obj : (value as T);
  }
  const [head, ...rest] = path;
  // May be null/undefined/primitive when walking a sparse path — optional
  // index keeps the same safe behavior the prior `as any` + `?.` had.
  const current = obj as Record<string | number, unknown> | null | undefined;
  if (typeof head === "number") {
    const child = current?.[head];
    const nextChild = setIn(child, rest, value);
    if (nextChild === child) return obj;
    const arr = Array.isArray(current) ? [...current] : [];
    arr[head] = nextChild;
    return arr as T;
  }
  const child = current?.[head];
  const nextChild = setIn(child, rest, value);
  if (nextChild === child) return obj;
  return (current ? { ...current, [head]: nextChild } : { [head]: nextChild }) as T;
}

/**
 * Holds the canvas state and exposes `dispatch(patch)` to descendant
 * `<Editable>` components. Per-field patches are coalesced into a
 * whole-canvas `onSave` call on a debounce — granular client-side,
 * single-write server-side. See ADR-009.
 *
 * Throws (via `useEditMode()`) if a descendant component is rendered
 * outside this provider.
 *
 * NOTE: unrelated to `src/components/inline-edit/edit-mode-context.tsx`,
 * which is a pre-existing portal-only `{ editMode: boolean }` toggle.
 * The legacy one will be retired in favor of this when the portal
 * adopts the block-canvas runtime (tracked under PLA-436 phase 2).
 */
export function EditModeProvider({
  initialMode = "live",
  initialBlocks = [],
  onSave,
  saveDebounceMs = 600,
  children,
}: EditModeProviderProps) {
  const [blocks, setBlocks] = useState<ReadonlyArray<Block>>(initialBlocks);
  // mode is fixed at the Provider's lifetime in v1 — no public setter.
  // Callers swap modes by remounting the Provider with a new prop
  // (e.g. the editor route mounts with mode="edit"; the live route
  // mounts with mode="live"). This keeps the contract small.
  const mode: EditMode = initialMode;

  // Stable ref so the debounce effect doesn't re-run when `onSave`
  // identity changes between renders.
  const onSaveRef = useRef(onSave);
  useEffect(() => {
    onSaveRef.current = onSave;
  }, [onSave]);

  // Skip the very first effect tick so we don't fire onSave with the
  // initial state (consumer hasn't done anything yet).
  const hasMountedRef = useRef(false);
  useEffect(() => {
    if (mode !== "edit") return;
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      return;
    }
    // AbortController per debounce cycle. When a newer edit lands while
    // the previous save is still in-flight, we abort the prior controller
    // so the older save can be ignored by the consumer. Without this,
    // a slow save can resolve AFTER a faster newer save and overwrite
    // the canvas with stale blocks (last-write-wins, where "last" is
    // chronologically wrong).
    const controller = new AbortController();
    const t = setTimeout(() => {
      // Wrap the call so a thrown sync error doesn't propagate up the
      // setTimeout call stack (would surface as an unhandled error in
      // the host page). Async rejections fall through .catch() too.
      try {
        const result = onSaveRef.current?.(blocks, controller.signal);
        if (result instanceof Promise) result.catch(() => undefined);
      } catch {
        // Silently swallow — the consumer is responsible for surfacing
        // save failures via their own error UX (toast, banner, etc.).
        // Re-throwing here would crash the host page.
      }
    }, saveDebounceMs);
    return () => {
      clearTimeout(t);
      controller.abort();
    };
  }, [blocks, mode, saveDebounceMs]);

  const dispatch = useCallback((patch: BlockPatch) => {
    setBlocks((prev) => {
      // Early return for stale patches (e.g. targeting a block that's
      // since been deleted). Without this, prev.map() always allocates
      // a fresh array, triggering a re-render and re-arming the
      // debounced onSave for what is functionally a no-op.
      const idx = prev.findIndex((b) => b.id === patch.blockId);
      if (idx === -1) return prev;
      const target = prev[idx] as Block;
      const nextProps = setIn(target.props, patch.path, patch.value);
      // Reference-equal patch result → no real change; keep state stable.
      if (nextProps === target.props) return prev;
      const next = prev.slice();
      next[idx] = { ...target, props: nextProps };
      return next;
    });
  }, []);

  // Memoize the context value so descendants don't re-render every time
  // the provider re-renders (only when blocks/mode/dispatch actually change).
  const value = useMemo<EditModeContextValue>(
    () => ({ mode, blocks, dispatch: mode === "edit" ? dispatch : noopDispatch }),
    [mode, blocks, dispatch],
  );

  return <EditModeContext.Provider value={value}>{children}</EditModeContext.Provider>;
}

// Singleton no-op so `dispatch` identity is stable across `live`/`preview`
// renders — descendants depending on it via useEffect/useCallback get a
// stable dep, and the memoized context value above gets a stable input.
function noopDispatch(_patch: BlockPatch): void {
  // Intentional no-op — dispatches outside edit mode are dropped silently.
}
