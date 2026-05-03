import { createContext, useContext } from "react";

import type { PlayaOSContextValue } from "./types";

export const PlayaOSContext = createContext<PlayaOSContextValue | null>(null);

/**
 * Read the SDK context from inside a descendant of `<PlayaOSProvider>`.
 *
 * Throws a developer-facing error when called outside the Provider so
 * the missing-Provider mistake surfaces at the call site instead of as
 * a cryptic null-deref deeper in a hook or drop-in component.
 */
export function usePlayaOSContext(): PlayaOSContextValue {
  const ctx = useContext(PlayaOSContext);
  if (!ctx) {
    throw new Error(
      'usePlayaOSContext must be used inside a <PlayaOSProvider>. Wrap your app root in <PlayaOSProvider apiKey="..." organization="...">.',
    );
  }
  return ctx;
}
