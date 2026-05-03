import type { CSSProperties } from "react";

import type { PlayaOSAppearance } from "./types";

/**
 * Resolved (always-defined) appearance shape returned by `useAppearance()`.
 * Drop-in components receive this directly and decide how to merge their
 * own defaults with the consumer's slot overrides — no required helper to
 * use, just `cn(defaultClasses, elements.cardSlot)` if you want to merge,
 * or `elements.cardSlot ?? defaultClasses` if you want override-wins.
 */
export interface ResolvedAppearance {
  elements: Record<string, string>;
  variables: Record<string, string>;
}

const EMPTY_RESOLVED: ResolvedAppearance = Object.freeze({
  elements: Object.freeze({}) as Record<string, string>,
  variables: Object.freeze({}) as Record<string, string>,
});

export function resolveAppearance(appearance: PlayaOSAppearance | undefined): ResolvedAppearance {
  if (!appearance || (!appearance.elements && !appearance.variables)) return EMPTY_RESOLVED;
  return {
    elements: appearance.elements ?? {},
    variables: appearance.variables ?? {},
  };
}

// `colorPrimary` -> `color-primary`. Idempotent on already-kebab keys —
// `color-primary` stays `color-primary` because there are no uppercase
// chars to convert. Consumers can pass either style; we normalize to
// kebab-case so the resulting CSS custom property is idiomatic CSS.
function camelToKebab(key: string): string {
  return key.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
}

/**
 * Convert `appearance.variables` into the inline `style` object the
 * Provider's wrapper applies. Every variable becomes
 * `--playaos-<key>: <value>`. The wrapper itself is `display: contents`
 * so it doesn't perturb consumer layouts; CSS custom properties cascade
 * down to descendants regardless of the host element's display value.
 */
export function variablesToStyle(variables: Record<string, string>): CSSProperties {
  const style: Record<string, string> = { display: "contents" };
  for (const [key, value] of Object.entries(variables)) {
    style[`--playaos-${camelToKebab(key)}`] = value;
  }
  return style as CSSProperties;
}
