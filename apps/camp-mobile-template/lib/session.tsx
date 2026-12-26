// Signed-in state for the screens. The tokens themselves stay inside CampAuth.
import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from 'react';

import { services } from './native';

type SessionState = 'loading' | 'signed-in' | 'signed-out';

interface SessionValue {
  state: SessionState;
  error: string | null;
  signIn(): Promise<void>;
  signOut(): Promise<void>;
  /** Marks the session as gone, e.g. after the camp site rejected the token. */
  expire(): void;
}

const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>('loading');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!services) {
      setState('signed-out');
      return;
    }
    services.auth
      .hasSession()
      .then((signedIn) => setState(signedIn ? 'signed-in' : 'signed-out'))
      .catch(() => setState('signed-out'));
  }, []);

  const signIn = useCallback(async () => {
    if (!services) return;
    setError(null);
    try {
      if (await services.auth.signIn()) setState('signed-in');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Sign-in did not complete.');
    }
  }, []);

  const signOut = useCallback(async () => {
    await services?.auth.signOut();
    setState('signed-out');
  }, []);

  const expire = useCallback(() => setState('signed-out'), []);

  return (
    <SessionContext.Provider value={{ state, error, signIn, signOut, expire }}>
      {children}
    </SessionContext.Provider>
  );
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession must be used inside <SessionProvider>');
  return value;
}
