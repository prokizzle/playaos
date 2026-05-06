import { type Block, Canvas, EditModeProvider, marketingRegistry } from "@playaos/ui-kit";

export interface PageCanvasProps {
  readonly blocks: ReadonlyArray<Block>;
}

/**
 * Single-component wrapper around `EditModeProvider` + `Canvas` so
 * Astro can SSR the whole tree as one React component. The marketing
 * /pricing page mounts this without a `client:*` directive — Astro
 * renders it to static HTML at build time and ships zero JS to
 * visitors. Sharing the React component boundary keeps the context
 * provider and descendants (Editable, FeatureGrid) in the same tree
 * during SSR — separating them in the .astro file would emit each as
 * its own component invocation and the descendants' `useEditMode()`
 * calls would fail without a provider context.
 */
export default function PageCanvas({ blocks }: PageCanvasProps) {
  return (
    <EditModeProvider initialMode="live" initialBlocks={blocks}>
      <Canvas registry={marketingRegistry} />
    </EditModeProvider>
  );
}
