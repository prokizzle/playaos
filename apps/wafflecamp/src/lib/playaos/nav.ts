/**
 * Nav entries under `PLAYAOS_BACKEND=playaos` (ADR-103). Client-safe: callers
 * pass the portal origin from the server (`playaosPortalOrigin()`), which is
 * `null` on `legacy`.
 */

/** `linkOut` is the path on the PlayaOS portal; `hide` removes the entry. */
export type PlayaosNavDisposition = { linkOut: string } | "hide";

export interface DispositionedNavItem {
  href: string;
  external?: boolean;
  playaos?: PlayaosNavDisposition;
}

/** Legacy returns `items` untouched; playaos drops hidden entries and points link-outs at the portal. */
export function navForBackend<T extends DispositionedNavItem>(items: readonly T[], portalOrigin: string | null): T[] {
  if (portalOrigin === null) return [...items];
  return items.flatMap((item) => {
    if (item.playaos === "hide") return [];
    if (item.playaos) return [{ ...item, href: `${portalOrigin}${item.playaos.linkOut}`, external: true }];
    return [item];
  });
}
