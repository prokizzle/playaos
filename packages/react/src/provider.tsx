import { createContext, type ReactNode, useContext, useRef } from "react";

import type { PlayaOSClient } from "@playaos/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const PlayaOSContext = createContext<PlayaOSClient | null>(null);

interface PlayaOSProviderProps {
  client: PlayaOSClient;
  queryClient?: QueryClient;
  children: ReactNode;
}

export function PlayaOSProvider({ client, queryClient, children }: PlayaOSProviderProps) {
  // useRef creates one QueryClient per provider instance — avoids the module-level
  // singleton that would leak state across SSR requests.
  const fallbackRef = useRef<QueryClient | null>(null);
  if (!fallbackRef.current) fallbackRef.current = new QueryClient();
  const qc = queryClient ?? fallbackRef.current;

  return (
    <PlayaOSContext.Provider value={client}>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </PlayaOSContext.Provider>
  );
}

export function usePlayaOSClient(): PlayaOSClient {
  const client = useContext(PlayaOSContext);
  if (!client) {
    throw new Error(
      "usePlayaOSClient must be used inside <PlayaOSProvider>. " +
        "Wrap your component tree with <PlayaOSProvider client={client} />.",
    );
  }
  return client;
}
