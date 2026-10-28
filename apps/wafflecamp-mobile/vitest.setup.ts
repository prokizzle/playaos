// Setup for React Native testing with vitest

import { afterEach, vi } from 'vitest';

/** Avoid flaky hooks tests when a file enables fake timers and fails before restoring. */
afterEach(() => {
  vi.useRealTimers();
});

// Fix: __DEV__ is not defined (React Native global missing in jsdom)
// Used by expo-modules-core, lib/logger.ts, lib/sentry.ts
(globalThis as any).__DEV__ = true;

// Fix: expo-modules-core expects globalThis.expo with EventEmitter
globalThis.expo = globalThis.expo ?? {
  EventEmitter: class EventEmitter {
    private listeners = new Map<string, Set<Function>>();
    addListener(eventName: string, listener: Function) {
      if (!this.listeners.has(eventName)) this.listeners.set(eventName, new Set());
      this.listeners.get(eventName)!.add(listener);
      return { remove: () => this.listeners.get(eventName)?.delete(listener) };
    }
    removeListener(eventName: string, listener: Function) {
      this.listeners.get(eventName)?.delete(listener);
    }
    removeAllListeners(eventName: string) {
      this.listeners.delete(eventName);
    }
    emit(eventName: string, ...args: any[]) {
      this.listeners.get(eventName)?.forEach((fn) => fn(...args));
    }
  },
  modules: {},
};

// Fix: supabaseUrl is required (env vars needed at module load time)
process.env.EXPO_PUBLIC_SUPABASE_URL ??= 'https://test.supabase.co';
process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ??= 'test-anon-key';

// Fix: require() for image assets — intercept at Node module level
import Module from 'node:module';

const originalResolveFilename = (Module as any)._resolveFilename;
(Module as any)._resolveFilename = function (request: string, ...args: any[]) {
  if (/\.(png|jpe?g|gif|svg|webp|ico|bmp|tiff?)$/.test(request)) {
    return request; // return as-is, the load hook below handles it
  }
  return originalResolveFilename.call(this, request, ...args);
};

const originalLoad = (Module as any)._load;
(Module as any)._load = function (request: string, ...args: any[]) {
  if (/\.(png|jpe?g|gif|svg|webp|ico|bmp|tiff?)$/.test(request)) {
    return 'test-file-stub';
  }
  return originalLoad.call(this, request, ...args);
};
