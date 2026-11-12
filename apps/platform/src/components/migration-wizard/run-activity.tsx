"use client";

import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";

interface RunActivity {
  /** Bumped whenever an import, finalize or origin record ends in this console. */
  version: number;
  /** Bumped when "Record source project" ends: what each imported year can be finalized against changed. */
  originVersion: number;
  /** An import or finalize ended: the run history reloads. */
  runEnded(): void;
  /** "Record source project" ended: the run history and the imported years reload. */
  originRecorded(): void;
}

/** Outside a provider (a panel rendered on its own) nothing listens, so reporting does nothing. */
const ignore = (): void => undefined;

const RunActivityContext = createContext<RunActivity>({
  version: 0,
  originVersion: 0,
  runEnded: ignore,
  originRecorded: ignore,
});

/**
 * Org > Import (playa-0i3qp.11.5.13 PR 2b): one signal for the migration console, so the run history
 * reloads when the wizard's import, finalize or "Record source project" ends. No polling.
 */
export function RunActivityProvider({ children }: { children: ReactNode }) {
  const [version, setVersion] = useState(0);
  const [originVersion, setOriginVersion] = useState(0);
  const runEnded = useCallback(() => setVersion((v) => v + 1), []);
  const originRecorded = useCallback(() => {
    setVersion((v) => v + 1);
    setOriginVersion((v) => v + 1);
  }, []);
  const value = useMemo(
    () => ({ version, originVersion, runEnded, originRecorded }),
    [version, originVersion, runEnded, originRecorded],
  );
  return <RunActivityContext.Provider value={value}>{children}</RunActivityContext.Provider>;
}

export function useRunActivity(): RunActivity {
  return useContext(RunActivityContext);
}
