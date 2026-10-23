import "@testing-library/jest-dom/vitest";

import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

// Cleanup after each test
afterEach(() => {
  cleanup();
});

// jsdom doesn't implement HTMLDialogElement.showModal / close. Components that
// use the native <dialog> API rely on these methods; polyfill them so tests
// can mount such components without crashing.
if (typeof HTMLDialogElement !== "undefined") {
  if (typeof HTMLDialogElement.prototype.showModal !== "function") {
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement): void {
      this.open = true;
    };
  }
  if (typeof HTMLDialogElement.prototype.close !== "function") {
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement): void {
      this.open = false;
    };
  }
}

// jsdom has no ResizeObserver. Headless UI (Combobox, Popover, …) constructs one
// while tracking element movement, so components that use it crash without this.
if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class ResizeObserver {
    // Signatures mirror the DOM type so this stays assignable under lib.dom.
    // The callback is retained but never invoked: jsdom does no layout, so
    // there is no resize to report.
    constructor(private readonly callback: ResizeObserverCallback) {
      this.callback = callback;
    }
    observe(_target: Element, _options?: ResizeObserverOptions): void {
      // Nothing ever resizes, so the callback stays unfired.
    }
    unobserve(_target: Element): void {
      // Nothing was observed.
    }
    disconnect(): void {
      // Nothing was observed.
    }
  };
}

// Mock environment variables (Vercel Supabase integration names)
vi.stubEnv("SUPABASE_URL", "http://localhost:54321");
vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://localhost:54321");
vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-anon-key");
vi.stubEnv("SUPABASE_SECRET_KEY", "test-service-role-key");
