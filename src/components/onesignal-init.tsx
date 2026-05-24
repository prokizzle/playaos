"use client";

import { useCallback } from "react";

import Script from "next/script";

import { logError } from "@playa-os/portal-infra/errors/logger";

declare global {
  interface Window {
    OneSignalDeferred?: Array<(OneSignal: { init: (config: { appId: string }) => Promise<void> }) => Promise<void>>;
  }
}

const appId = process.env.NEXT_PUBLIC_ONESIGNAL_APP_ID;
const isProduction = process.env.NODE_ENV === "production";

export function OneSignalInit() {
  const handleLoad = useCallback(() => {
    if (!appId) return;
    window.OneSignalDeferred = window.OneSignalDeferred || [];
    window.OneSignalDeferred.push(async (OneSignal) => {
      try {
        await OneSignal.init({ appId });
      } catch (error) {
        logError(error, { action: "OneSignal.init" });
      }
    });
  }, []);

  const handleError = useCallback((e: Error) => {
    logError(e, { action: "OneSignalSDK.load" });
  }, []);

  if (!appId || !isProduction) return null;

  return (
    <Script
      src="https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js"
      strategy="afterInteractive"
      onLoad={handleLoad}
      onError={handleError}
    />
  );
}
