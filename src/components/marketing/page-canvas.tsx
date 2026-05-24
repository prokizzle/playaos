"use client";

import { type Block, Canvas, EditModeProvider, marketingRegistry } from "@playaos/ui-kit";

export interface PageCanvasProps {
  readonly blocks: ReadonlyArray<Block>;
}

/**
 * Wraps `EditModeProvider` + `Canvas` so marketing pages can render the block
 * canvas as one React tree. In live mode the provider and registry-backed
 * blocks stay in the same boundary during SSR.
 */
export function PageCanvas({ blocks }: PageCanvasProps) {
  return (
    <EditModeProvider initialMode="live" initialBlocks={blocks}>
      <Canvas registry={marketingRegistry} />
    </EditModeProvider>
  );
}
