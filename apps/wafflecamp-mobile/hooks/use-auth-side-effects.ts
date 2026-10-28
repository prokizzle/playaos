import { type Session } from '@supabase/supabase-js';
import { useEffect } from 'react';
import { setPushTokenSession, syncPushToken } from '@/lib/push-notifications';

interface Options {
  session: Session | null;
  isLoading: boolean;
}

export function useAuthSideEffects({ session, isLoading }: Options) {
  const userId = session?.user.id ?? null;
  useEffect(() => {
    setPushTokenSession(userId);
    if (isLoading) return;
    if (userId) {
      void syncPushToken(userId);
    }
  }, [userId, isLoading]);
}
