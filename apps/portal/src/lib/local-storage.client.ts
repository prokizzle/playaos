"use client";

import { logDebug } from "@playa-os/portal-infra/errors/logger";

export function setLocalStorageValue(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch (_error) {
    logDebug("Failed to write localStorage value", { action: "setLocalStorageValue", extra: { key } });
  }
}

export function getLocalStorageValue(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
