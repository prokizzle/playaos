"use client";

import type { Block, BlockRegistry } from "./block-registry";
import { useEditModeOrNull } from "./EditModeProvider";

export interface CanvasProps {
  readonly registry: BlockRegistry;
  /**
   * Initial blocks for live/preview-only contexts where no
   * `<EditModeProvider>` is mounted (e.g. a static marketing page).
   * When wrapped in a Provider, the provider's blocks state is the
   * source of truth and this prop is ignored — that's how dispatch
   * updates flow into the rendered tree without re-mounting.
   */
  readonly blocks?: ReadonlyArray<Block>;
  /**
   * Called once per unique unknown `kind` encountered while rendering.
   * Lets consumers route stale-registry signals to their own logger
   * (Sentry, etc.) instead of relying on the default console.warn —
   * which only fires in development to avoid log spam in production.
   */
  readonly onUnknownKind?: (kind: string, blockId: string) => void;
}

/**
 * Pure renderer — iterates blocks in order and looks up each `kind`
 * against `registry`. Unknown kinds soft-fail (notify + skip), never
 * throw, so a stale `blocks` jsonb row pointing at a removed block kind
 * doesn't take down the whole page.
 *
 * **Source of truth.** When mounted inside an `<EditModeProvider>`,
 * Canvas reads blocks from the provider's state — so `dispatch(patch)`
 * calls flow into the rendered tree on the next React tick (Editable
 * fields receive fresh `value` props). When mounted standalone (no
 * provider), Canvas uses the `blocks` prop directly. Pass `blocks` in
 * one place — passing both does nothing useful since the provider
 * always wins when present.
 *
 * In development, unknown kinds emit a `console.warn` once per unique
 * kind (deduped via a per-render Set). In production the default is
 * silent — pass `onUnknownKind` to route the signal to your own logger.
 *
 * Rendering is identical in `live`, `preview`, and `edit` modes —
 * mode-aware chrome (selection rings, drag handles) is added by the
 * editor surface (PLA-442) at a higher level. Editable fields inside a
 * block render handle their own mode-aware swap via `<Editable>`.
 *
 * Empty blocks array → empty fragment, so consumers can mount Canvas
 * unconditionally without guarding for "no blocks yet" themselves.
 */
export function Canvas({ registry, blocks: blocksProp, onUnknownKind }: CanvasProps): React.JSX.Element {
  const ctx = useEditModeOrNull();
  const blocks = ctx?.blocks ?? blocksProp ?? [];
  const warned = new Set<string>();

  return (
    <>
      {blocks.map((block) => {
        const def = registry[block.kind];
        if (!def) {
          if (!warned.has(block.kind)) {
            warned.add(block.kind);
            if (onUnknownKind) {
              onUnknownKind(block.kind, block.id);
            } else if (process.env.NODE_ENV !== "production") {
              // biome-ignore lint/suspicious/noConsole: dev-only warning for stale registry entries
              console.warn(
                `[Canvas] Unknown block kind "${block.kind}" at id="${block.id}". Skipping. (Did the registry drop this kind?)`,
              );
            }
          }
          return null;
        }
        const Render = def.render;
        return <Render key={block.id} id={block.id} props={block.props} />;
      })}
    </>
  );
}
