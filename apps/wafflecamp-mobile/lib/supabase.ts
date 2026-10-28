import { createClient, processLock } from '@supabase/supabase-js';
import { getRandomValues, randomUUID } from 'expo-crypto';
import { AppState, Platform } from 'react-native';
import { resolveApiBaseUrl } from '@/lib/api-base-url';
import { createChunkedSecureStorage } from '@/lib/auth/secure-storage';
import { type CancellableIdleTask, scheduleIdleTask } from '@/lib/schedule-idle-task';
import type { Database } from '@/types/database';
import 'react-native-url-polyfill/auto';

export { createChunkedSecureStorage } from '@/lib/auth/secure-storage';

let storage: {
  getItem: (key: string) => string | null | Promise<string | null>;
  setItem: (key: string, value: string) => void | Promise<void>;
  removeItem: (key: string) => void | Promise<void>;
};

if (Platform.OS !== 'web') {
  // Hermes need not provide Web Crypto. Never let auth-js use Math.random for PKCE.
  const crypto = globalThis.crypto ?? {};
  if (!globalThis.crypto?.getRandomValues) {
    Object.defineProperty(crypto, 'getRandomValues', { value: getRandomValues });
  }
  if (!globalThis.crypto?.randomUUID) {
    Object.defineProperty(crypto, 'randomUUID', { value: randomUUID });
  }
  if (!globalThis.crypto) {
    Object.defineProperty(globalThis, 'crypto', { value: crypto, configurable: true });
  }
}

if (Platform.OS !== 'web') {
  storage = createChunkedSecureStorage();
} else {
  storage = {
    getItem: (key: string) =>
      typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null,
    setItem: (key: string, value: string) => {
      if (typeof localStorage !== 'undefined') localStorage.setItem(key, value);
    },
    removeItem: (key: string) => {
      if (typeof localStorage !== 'undefined') localStorage.removeItem(key);
    },
  };
}

const rawSupabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL!;
// Android emulator can't reach host localhost — remap to 10.0.2.2
export const supabaseUrl =
  Platform.OS === 'android'
    ? rawSupabaseUrl.replace('://localhost', '://10.0.2.2').replace('://127.0.0.1', '://10.0.2.2')
    : rawSupabaseUrl;
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY!;

export const supabase = createClient<Database>(supabaseUrl, supabaseAnonKey, {
  auth: {
    storage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
    flowType: 'pkce',
    // Serialize auth operations. On React Native there is no navigator.locks, so
    // auth-js defaults to a no-op lock — letting setSession race _recoverAndRefresh
    // (triggered by startAutoRefresh on foreground). That race reads storage
    // mid-write, fails validation, and calls _removeSession(), wiping the session
    // immediately after Google sign-in. processLock chains auth ops so they can't
    // interleave. (auth-js 2.105.0; getSession always re-reads storage.)
    lock: processLock,
    // Google waits for initialization before creating a verifier, then upgrades
    // a native plain challenge to S256 with Expo Crypto before opening the browser.
  },
});

if (Platform.OS !== 'web') {
  let pendingRefresh: CancellableIdleTask | null = null;
  AppState.addEventListener('change', (state) => {
    if (state === 'active') {
      // Defer off the resume path so the session keychain reads triggered by
      // auto-refresh don't block the main thread during foreground transition.
      pendingRefresh?.cancel();
      pendingRefresh = scheduleIdleTask(() => {
        pendingRefresh = null;
        supabase.auth.startAutoRefresh();
      });
    } else {
      // Cancel a still-pending start so we can't re-enable auto-refresh after
      // backgrounding (the deferred callback would otherwise outrun stopAutoRefresh).
      pendingRefresh?.cancel();
      pendingRefresh = null;
      supabase.auth.stopAutoRefresh();
    }
  });
}

export const apiBaseUrl = resolveApiBaseUrl(process.env.EXPO_PUBLIC_API_BASE_URL);
