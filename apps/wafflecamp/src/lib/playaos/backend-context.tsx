"use client";

import { createContext, type ReactNode, useContext } from "react";

const BackendContext = createContext<"legacy" | "playaos">("legacy");

export function PlayaosBackendProvider({ backend, children }: { backend: "legacy" | "playaos"; children: ReactNode }) {
  return <BackendContext.Provider value={backend}>{children}</BackendContext.Provider>;
}

export function usePlayaosBackend() {
  return useContext(BackendContext);
}
