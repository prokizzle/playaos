"use client";

import { useRealtimeApplication } from "./use-realtime-application";

/** Invisible client component that subscribes to realtime updates for a single application. */
export function RealtimeApplicationListener({ applicationId }: { applicationId: string }) {
  useRealtimeApplication(applicationId);
  return null;
}
