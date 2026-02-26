"use client";

import { useEffect } from "react";

import { logError } from "@/lib/errors/logger";

declare global {
  interface Window {
    OneSignalDeferred?: Array<(OneSignal: { init: (config: { appId: string }) => Promise<void> }) => Promise<void>>;
  }
}

const appId = process.env.NEXT_PUBLIC_ONESIGNAL_APP_ID;
const isProduction = process.env.NODE_ENV === "production";

export function OneSignalInit() {
  useEffect(() => {
    if (!appId || !isProduction) return;

    window.OneSignalDeferred = window.OneSignalDeferred || [];
    window.OneSignalDeferred.push(async (OneSignal) => {
      try {
        await OneSignal.init({ appId });
      } catch (error) {
        logError(error, { action: "OneSignal.init" });
      }
    });
  }, []);

  return null;
}
