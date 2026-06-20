/**
 * SECURITY (PLA-821): `@cyntler/react-doc-viewer`'s TXTRenderer renders unsanitized
 * `.txt` content — a moderate stored-XSS vector with no upstream patch. We drop any
 * renderer that handles the plain-text "txt" type. With no txt renderer present the
 * viewer cannot render `.txt` inline; users open those files via the Download /
 * Open-in-new-tab actions instead.
 *
 * This lives as a standalone, unit-tested helper (see `doc-viewer-renderers.test.ts`)
 * so that a future library upgrade which changes the renderer shape — or stops
 * tagging the txt renderer with "txt" — fails the test loudly instead of silently
 * re-exposing the vector.
 */

/** The file-type tag carried by the renderer we must exclude. */
export const UNSAFE_RENDERER_FILE_TYPE = "txt";

/** Minimal shape we rely on from `DocViewerRenderers` (typed as `any[]` upstream). */
export interface DocViewerRendererLike {
  fileTypes?: string[];
}

/** Returns the renderer list with any txt-handling (unsafe) renderer removed. */
export function excludeUnsafeRenderers<T extends DocViewerRendererLike>(renderers: T[]): T[] {
  return renderers.filter((renderer) => !renderer.fileTypes?.includes(UNSAFE_RENDERER_FILE_TYPE));
}
