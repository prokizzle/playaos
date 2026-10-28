import * as Updates from 'expo-updates';
import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { getIsOnline } from '@/lib/offline/network';
import { type OtaUpdatesApi, runOtaUpdateCheck } from '@/lib/ota-update';
import { queryClient } from '@/lib/query-client';
import { type CancellableIdleTask, scheduleIdleTask } from '@/lib/schedule-idle-task';
import { clearOtaReloadInProgress, markOtaReloadInProgress } from '@/lib/sentry-filters';
import { supabase } from '@/lib/supabase';

export type UseOtaUpdateDeps = {
  /** Defaults to expo-updates — pass a mock in tests */
  updates?: OtaUpdatesApi;
  /**
   * Subscribe to app state changes. Default uses `AppState.addEventListener('change', ...)`.
   * Inject in tests to simulate foreground without mocking all of react-native.
   */
  addAppStateListener?: (listener: (nextAppState: string) => void) => { remove: () => void };
  /** Connectivity check — skip the update check when offline. Inject in tests. */
  isOnline?: () => Promise<boolean>;
};

function defaultAddAppStateListener(listener: (nextAppState: string) => void): {
  remove: () => void;
} {
  return AppState.addEventListener('change', (next) => {
    listener(next as string);
  });
}

/**
 * Checks for OTA updates on mount and when the app returns to foreground.
 * Returns `updateReady` once an update has been fetched and is ready to apply.
 */
export function useOtaUpdate(deps: UseOtaUpdateDeps = {}) {
  const updates = deps.updates ?? Updates;
  const addAppStateListener = deps.addAppStateListener ?? defaultAddAppStateListener;
  const isOnline = deps.isOnline ?? getIsOnline;

  const [updateReady, setUpdateReady] = useState(false);

  useEffect(() => {
    if (__DEV__) return;

    let checking = false;

    async function check() {
      // Debounce overlapping checks so rapid foreground toggles don't pile up.
      if (checking) return;
      checking = true;
      try {
        // Skip when offline so checkForUpdateAsync doesn't block on an
        // unreachable update server.
        if (!(await isOnline())) return;
        const ready = await runOtaUpdateCheck(updates);
        if (ready) setUpdateReady(true);
      } finally {
        checking = false;
      }
    }

    // Defer off the critical path so update checks never block app start or
    // the foreground transition.
    let pendingCheck: CancellableIdleTask | null = scheduleIdleTask(() => void check());

    const sub = addAppStateListener((state) => {
      if (state === 'active') {
        pendingCheck?.cancel();
        pendingCheck = scheduleIdleTask(() => void check());
      }
    });

    return () => {
      pendingCheck?.cancel();
      sub.remove();
    };
  }, [updates, addAppStateListener, isOnline]);

  const reloadApp = useCallback(async () => {
    // Cancel all in-flight React Query fetches so their JSI-backed Promises
    // resolve/reject before reloadAsync() tears down the JS runtime. Without
    // this the Pointer::~Pointer destructor fires against an already-gone
    // runtime, causing EXC_BAD_ACCESS.
    markOtaReloadInProgress();
    try {
      await queryClient.cancelQueries();
    } catch {
      // Don't block the reload if query cancellation fails
    }
    // Flush the microtask queue so cancelled promises can settle and release
    // their JSI references before the runtime is destroyed.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    try {
      await supabase.removeAllChannels();
    } catch {
      // Don't block the reload if channel cleanup fails
    }
    try {
      await updates.reloadAsync();
    } catch (error) {
      // Reload failed and the session keeps running — stop suppressing
      // AbortErrors so real ones surface again.
      clearOtaReloadInProgress();
      throw error;
    }
  }, [updates]);

  return { updateReady, reloadApp };
}
