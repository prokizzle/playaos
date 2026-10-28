import type { Session } from '@supabase/supabase-js';
import { create } from 'zustand';
import { logger } from '@/lib/logger';
import { getProfileRole } from '@/lib/queries/profiles';
import { Sentry } from '@/lib/sentry';
import { supabase } from '@/lib/supabase';
import { parseUserRole, type UserRole } from '@/types/auth';

interface AuthState {
  session: Session | null;
  role: UserRole;

  isLoading: boolean;
  roleError: boolean;

  setSession: (session: Session | null) => void;
  retryRoleResolution: () => void;
  clearSession: () => void;

  setLoading: (loading: boolean) => void;
  reset: () => void;
}

const initialState = {
  session: null,
  role: 'unknown' as UserRole,

  isLoading: true,
  roleError: false,
};

// Cache the resolved role per user ID so repeated auth events don't trigger re-queries
let cachedUserId: string | null = null;
let cachedRole: UserRole | null = null;
let roleResolutionRevision = 0;

function sessionRole(session: Session): UserRole {
  try {
    const payload = session.access_token.split('.')[1];
    if (!payload) return 'unknown';
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
    const claims: unknown = JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')));
    if (!claims || typeof claims !== 'object' || !('user_role' in claims)) return 'unknown';
    return typeof claims.user_role === 'string' ? parseUserRole(claims.user_role) : 'unknown';
  } catch {
    return 'unknown';
  }
}

function resolveRoleFromProfile(
  userId: string,
  set: (partial: Partial<AuthState>) => void,
  isCurrentSession: () => boolean,
) {
  set({ isLoading: true, roleError: false });
  (
    getProfileRole(supabase, userId) as unknown as Promise<{
      data: { role: string } | null;
      error: Error | null;
    }>
  )
    .then(({ data, error }) => {
      if (!isCurrentSession()) {
        return;
      }
      if (error) {
        logger.captureException(error, { context: 'auth-role-resolve', userId });
        set({ role: 'unknown', isLoading: false, roleError: true });
        return;
      }
      const role = parseUserRole(data?.role ?? null);
      cachedUserId = userId;
      cachedRole = role;
      set({ role, isLoading: false, roleError: false });
    })
    .catch((err: unknown) => {
      if (!isCurrentSession()) {
        return;
      }
      logger.captureException(err, { context: 'auth-role-resolve', userId });
      set({ role: 'unknown', isLoading: false, roleError: true });
    });
}

export const useAuthStore = create<AuthState>((set, get) => ({
  ...initialState,

  setSession: (session) => {
    const revision = ++roleResolutionRevision;
    if (!session) {
      cachedUserId = null;
      cachedRole = null;
      Sentry.setUser(null);
      set({ session: null, role: 'unknown', isLoading: false, roleError: false });
      return;
    }

    Sentry.setUser({ id: session.user.id });
    // The SDK session's server-issued custom claim matches server authorization.
    // User-editable metadata must never grant client roles.
    const claimedRole = sessionRole(session);
    if (claimedRole !== 'unknown') {
      cachedUserId = session.user.id;
      cachedRole = claimedRole;
      set({ session, role: cachedRole, isLoading: false, roleError: false });
      return;
    }

    // Use cached role if same user
    if (cachedUserId === session.user.id && cachedRole && cachedRole !== 'unknown') {
      set({ session, role: cachedRole, isLoading: false, roleError: false });
      return;
    }

    // Fall back to profiles table
    set({ session, role: 'unknown', isLoading: true });
    resolveRoleFromProfile(
      session.user.id,
      set,
      () => revision === roleResolutionRevision && get().session?.user.id === session.user.id,
    );
  },

  retryRoleResolution: () => {
    const { session } = useAuthStore.getState();
    if (!session) return;
    const revision = ++roleResolutionRevision;
    resolveRoleFromProfile(
      session.user.id,
      set,
      () => revision === roleResolutionRevision && get().session?.user.id === session.user.id,
    );
  },

  clearSession: () => {
    roleResolutionRevision++;
    cachedUserId = null;
    cachedRole = null;
    Sentry.setUser(null);
    set({ session: null, role: 'unknown', isLoading: false, roleError: false });
  },

  setLoading: (isLoading) => set({ isLoading }),

  reset: () => {
    roleResolutionRevision++;
    cachedUserId = null;
    cachedRole = null;
    set(initialState);
  },
}));
