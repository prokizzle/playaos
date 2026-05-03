"use client";

import { useMemo } from "react";

import { type ResolvedAppearance, resolveAppearance } from "../appearance";
import { usePlayaOSContext } from "../context";

/**
 * Read the active appearance config — slot class overrides + CSS variable
 * overrides — that the consumer passed to `<PlayaOSProvider>`.
 *
 * Returns a stable, always-defined shape. When the consumer didn't pass
 * `appearance`, both maps are empty objects (not `undefined`), so drop-in
 * components don't need optional chaining at every consumption site:
 *
 * ```tsx
 * function DuesPaymentWidget() {
 *   const { elements } = useAppearance();
 *   return (
 *     <Card className={cn("my-default-card", elements.duesCard)}>
 *       <Button className={cn("my-default-button", elements.duesPayButton)}>
 *         Pay
 *       </Button>
 *     </Card>
 *   );
 * }
 * ```
 *
 * Drop-in components decide their own merge semantics — pass `elements.X`
 * after a default class to merge (consumer extends), or use `??` for
 * override-wins. The hook stays opinion-free; merging is per-component.
 *
 * Throws if used outside `<PlayaOSProvider>`.
 */
export function useAppearance(): ResolvedAppearance {
  const { appearance } = usePlayaOSContext();
  return useMemo(() => resolveAppearance(appearance), [appearance]);
}
