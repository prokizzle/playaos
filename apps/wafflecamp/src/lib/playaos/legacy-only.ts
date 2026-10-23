/**
 * Guard for legacy-only code paths during the PlayaOS cutover (PLA-1188 / ADR-095).
 *
 * Some features have no `/api/v1` equivalent yet and are recorded as deferred
 * rows. Under `PLAYAOS_BACKEND=playaos` they must fail loudly rather than fall
 * back to the legacy database, which would split data across two backends.
 */
import { globalBackend } from "./flag";

/** Thrown when a deferred, legacy-only feature is reached under `PLAYAOS_BACKEND=playaos`. */
export class PlayaosDeferredError extends Error {
  readonly feature: string;

  constructor(feature: string) {
    super(`${feature} is not available on the PlayaOS backend yet (deferred; PLAYAOS_BACKEND=playaos)`);
    this.name = "PlayaosDeferredError";
    this.feature = feature;
  }
}

/** Throws {@link PlayaosDeferredError} when the global backend is `playaos`; no-op on `legacy`. */
export function assertLegacyBackend(feature: string): void {
  if (globalBackend() === "playaos") {
    throw new PlayaosDeferredError(feature);
  }
}
