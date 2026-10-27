import type { ErrorEvent, EventHint } from "@sentry/nextjs";

import { isDomEventLike } from "./dom-event";

/** Stack text from Sentry exception + optional original Error — used to narrow noisy fetch filters. */
const collectErrorStackText = (event: ErrorEvent, hint?: EventHint): string => {
  const chunks: string[] = [];
  const values = event.exception?.values;
  if (Array.isArray(values)) {
    for (const value of values) {
      if (value?.stacktrace?.frames) {
        for (const frame of value.stacktrace.frames) {
          for (const part of [frame.filename, frame.abs_path, frame.function] as const) {
            if (part) chunks.push(part);
          }
        }
      }
    }
  }
  const original = hint?.originalException;
  if (original instanceof Error && typeof original.stack === "string") {
    chunks.push(original.stack);
  }
  return chunks.join("\n");
};

const stackLooksLikeBrowserExtension = (stack: string): boolean =>
  stack.includes("chrome-extension://") ||
  stack.includes("moz-extension://") ||
  stack.includes("safari-web-extension://");

/** Bundles / framework paths that indicate first-party app code (not generic browser noise). */
const stackLooksLikeAppCode = (stack: string): boolean =>
  stack.includes("/_next/static/") ||
  stack.includes("webpack-internal:///(app") ||
  stack.includes("webpack-internal:///(pages") ||
  stack.includes("app-pages-browser") ||
  /^src\//m.test(stack) ||
  stack.includes("/src/") ||
  stack.includes("\\src\\");

export function filterClientSentryEvent(event: ErrorEvent, hint?: EventHint): ErrorEvent | null {
  const parts: string[] = [];

  if (typeof event.message === "string") {
    parts.push(event.message);
  }

  const exceptionValues = event.exception?.values;
  if (Array.isArray(exceptionValues)) {
    for (const value of exceptionValues) {
      if (!value) continue;
      if (typeof value.type === "string" && value.type.length > 0) {
        parts.push(value.type);
      }
      if (typeof value.value === "string") {
        parts.push(value.value);
      }
    }
  }

  const original = (hint as { originalException?: unknown } | undefined)?.originalException;
  if (typeof original === "string") {
    parts.push(original);
  } else if (original && typeof (original as { message?: unknown }).message === "string") {
    parts.push((original as { message: string }).message);
  }

  const combined = parts.join(" | ");
  if (combined.includes("Hydration Error")) return null;

  // WAFFLES-ADMIN-A0 comes from Vercel's injected feedback toolbar, not the
  // payment page. Preserve mixed stacks so app storage failures stay visible.
  if (combined.includes("Cannot read properties of null") && combined.includes("getItem")) {
    const stackText = collectErrorStackText(event, hint);
    if (stackText.includes("/_next-live/feedback/") && !stackLooksLikeAppCode(stackText)) return null;
  }

  if (
    combined.includes("OneSignalSDK.sw.js") ||
    combined.includes("OneSignalSDK.page.js") ||
    // ServiceWorker registration failure when the SDK script is behind a redirect —
    // browser security policy blocks this, not actionable from our code (WAFFLES-ADMIN-2H)
    (combined.includes("OneSignalSDKWorker") && combined.includes("ServiceWorker"))
  ) {
    return null;
  }

  // Script/chunk load failures from dynamic import() — the rejection reason is
  // a DOM ErrorEvent that serializes to {"isTrusted":true}. Not an app bug.
  // Sentry's own handler captures it as <unknown> (WAFFLES-ADMIN-7C); our
  // GlobalErrorHandlers captures it as Error: {"isTrusted":true} (WAFFLES-ADMIN-44).
  if (isDomEventLike(hint?.originalException) || isDomEventLike(event.extra?.originalError)) {
    return null;
  }

  // Firebase Remote Config IDBDatabase "storage-open" error — surfaces when a cached
  // version of the Firebase SDK tries to open its IndexedDB store. Defense-in-depth:
  // suppress regardless of whether Firebase is in the bundle. (WAFFLES-ADMIN-7B)
  if (combined.includes("remoteconfig/storage-open")) {
    return null;
  }

  // Firefox browser/reader-mode extension injects __firefox__ globals
  // that throw ReferenceError/TypeError — not our code (WAFFLES-ADMIN-58/59)
  if (combined.includes("__firefox__")) {
    return null;
  }

  // Givebutter payment widget cross-origin errors in restrictive browsers
  // (DuckDuckGo, in-app browsers) — not actionable (WAFFLES-ADMIN-44/5E)
  if (combined.includes("invalid origin")) {
    return null;
  }

  // In-app browsers (Instagram/Facebook on iOS) inject a native-bridge script
  // that calls `window.webkit.messageHandlers` (sendDataToNative /
  // sendPageHideMessage) and throws when the handler isn't present in the
  // webview. Third-party injected code, not ours — our app never references it.
  // (WAFFLES-ADMIN-8G)
  if (combined.includes("window.webkit.messageHandlers")) {
    return null;
  }

  // Instagram Android in-app WebView injects a native-bridge script
  // (navigation_performance_logger_android / sendDataToNative) that calls
  // postMessage to a Java object already destroyed on page unload.
  // Third-party noise — our app never references these. (WAFFLES-ADMIN-8X)
  if (
    combined.includes("Java object is gone") ||
    combined.includes("navigation_performance_logger_android") ||
    combined.includes("sendDataToNative")
  ) {
    return null;
  }

  // Browser extension errors: runtime.sendMessage when tab is closed (WAFFLES-ADMIN-45)
  if (combined.includes("runtime.sendMessage") && combined.includes("Tab not found")) {
    return null;
  }

  // Supabase domain restriction errors from preview deployments or
  // wrong domain — not actionable from our code (WAFFLES-ADMIN-1K)
  if (combined.includes("Can only be used on:")) {
    return null;
  }

  // Chrome autofill/credential manager IndexedDB error — fired when Chrome's
  // internal password manager tries to update a credential that no longer
  // exists in its IDBObjectStore. Originates from browser internals (no stack
  // trace), not our code. Triggered on auth forms. (WAFFLES-ADMIN-5X)
  if (combined.includes("Object Not Found Matching Id:")) {
    return null;
  }

  // Browser extension DOM manipulation — extensions inject scripts that
  // read/modify the DOM and throw when nodes are removed by React re-renders.
  // No app stack trace, not actionable. (WAFFLES-ADMIN-3V, 3H, 3M)
  if (
    (combined.includes("parentNode") && combined.includes("Cannot read properties of null")) ||
    (combined.includes("selectNode") && combined.includes("no parent"))
  ) {
    const stackText = collectErrorStackText(event, hint).trim();
    if (stackText === "" || stackLooksLikeBrowserExtension(stackText) || !stackLooksLikeAppCode(stackText)) {
      return null;
    }
  }

  // Generic browser network errors — "Load failed" (Safari) and "network error"
  // (Firefox) with no app stack are transient connectivity issues, not bugs.
  // (WAFFLES-ADMIN-2D, 3Q)
  if ((combined.includes("Load failed") || combined.includes("network error")) && combined.includes("TypeError")) {
    const stackText = collectErrorStackText(event, hint).trim();
    if (stackText === "" || stackLooksLikeBrowserExtension(stackText)) {
      return null;
    }
    if (!stackLooksLikeAppCode(stackText)) {
      return null;
    }
  }

  // IndexedDB errors from browser internals — user cleared site data or
  // navigated away mid-transaction. Suppress when there is no stack or the
  // stack is extension-only; keep events when any non-extension frames exist
  // (first-party, CDN, or unknown) so real library issues stay visible.
  // (WAFFLES-ADMIN-4Y, 5V)
  if (
    combined.includes("Database deleted by request of the user") ||
    (combined.includes("AbortError") && combined.includes("transaction was aborted"))
  ) {
    const stackText = collectErrorStackText(event, hint).trim();
    if (stackText === "" || stackLooksLikeBrowserExtension(stackText)) {
      return null;
    }
  }

  // Next.js server-action "unexpected response" error — occurs when a server
  // action is invoked after session expiry but before the SIGNED_OUT event fires.
  // SessionMonitor catches this and redirects to /login. Suppress stack-less or
  // extension-originated instances; keep events with first-party app frames so
  // genuine server-action regressions still surface.
  if (combined.includes("An unexpected response was received from the server.")) {
    const stackText = collectErrorStackText(event, hint).trim();
    if (stackText === "" || stackLooksLikeBrowserExtension(stackText)) {
      return null;
    }
    if (stackLooksLikeAppCode(stackText)) {
      return null;
    }
    // Unknown origin — let it through for visibility
    return event;
  }

  // Transient `fetch` failures (offline, extensions) — noisy when there is no
  // app stack. Keep events that include first-party frames so real API failures
  // still surface (CodeRabbit review on WAFW-277).
  if (combined.includes("Failed to fetch") && combined.includes("TypeError")) {
    const stackText = collectErrorStackText(event, hint).trim();
    // Extension bundles may include `/src/` — classify as extension before app heuristics.
    if (stackText === "" || stackLooksLikeBrowserExtension(stackText)) {
      return null;
    }
    if (stackLooksLikeAppCode(stackText)) {
      return event;
    }
    return event;
  }

  return event;
}
