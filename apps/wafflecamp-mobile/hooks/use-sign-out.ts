import { logger } from '@/lib/logger';
import { clearPushToken } from '@/lib/push-notifications';
import { queryClient } from '@/lib/query-client';
import { deleteAllShiftEvents } from '@/lib/shift-calendar';
import { supabase } from '@/lib/supabase';
import { selectSessionUserId } from '@/stores/auth-selectors';
import { useAuthStore } from '@/stores/auth-store';
import { useEventScopeStore } from '@/stores/event-scope-store';

export async function signOut() {
  // SIGNED_OUT clears the store, and the token update still needs authentication.
  const userId = selectSessionUserId(useAuthStore.getState());
  if (userId) await clearPushToken(userId);
  try {
    const { error } = await supabase.auth.signOut();
    if (error) logger.captureException(error, { context: 'sign-out' });
  } catch (e: unknown) {
    // SDK/storage errors can reject instead of returning an AuthError.
    // Verify credential removal below before reporting a completed logout.
    logger.captureException(e, { context: 'sign-out' });
  }
  // auth-js removes persisted credentials even when its logout request fails.
  // Fail visibly if storage removal failed; never report a completed logout
  // while the SDK can still restore the account on the next launch.
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  if (data.session)
    throw new Error('Could not remove the saved session. Please try signing out again.');

  deleteAllShiftEvents();
  useAuthStore.getState().clearSession();
  // Forget this account's stored event pick, then clear what is in memory.
  useEventScopeStore.getState().forgetSelection();
  useEventScopeStore.getState().reset();
  queryClient.clear();
}
