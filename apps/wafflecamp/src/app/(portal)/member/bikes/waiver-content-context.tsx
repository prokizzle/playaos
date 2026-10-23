"use client";

import { createContext, type ReactNode, useContext } from "react";

interface WaiverContent {
  text: string;
  checkboxes: readonly string[];
}

const WaiverContentContext = createContext<WaiverContent | null>(null);

/**
 * Provides DustJunkie's waiver text + checkboxes once for the whole bike
 * catalog. The ~7KB verbatim agreement is identical for every bike, so passing
 * it as a prop to each card's booking modal would duplicate it N times in the
 * RSC/props payload. Supplying it once via context keeps a single copy.
 */
export function WaiverContentProvider({ text, checkboxes, children }: WaiverContent & { children: ReactNode }) {
  return <WaiverContentContext.Provider value={{ text, checkboxes }}>{children}</WaiverContentContext.Provider>;
}

export function useWaiverContent(): WaiverContent {
  const ctx = useContext(WaiverContentContext);
  if (!ctx) {
    throw new Error("useWaiverContent must be used within a WaiverContentProvider");
  }
  return ctx;
}
