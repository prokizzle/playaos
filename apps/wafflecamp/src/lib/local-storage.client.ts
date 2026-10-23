"use client";

import { logDebug } from "@/lib/errors/logger";

export function setLocalStorageValue(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch (_error) {
    logDebug("Failed to write localStorage value", { action: "setLocalStorageValue", extra: { key } });
  }
}

export function removeLocalStorageValue(key: string) {
  try {
    window.localStorage.removeItem(key);
  } catch (_error) {
    logDebug("Failed to remove localStorage value", { action: "removeLocalStorageValue", extra: { key } });
  }
}

export function getLocalStorageValue(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
