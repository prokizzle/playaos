"use client";

import type React from "react";

import { VercelToolbar } from "@vercel/toolbar/next";

/**
 * Injects the Vercel Toolbar in development.
 * On Vercel preview/production, the toolbar is automatically injected by the platform.
 */
export function VercelToolbarInject(): React.ReactElement | null {
  if (process.env.NODE_ENV !== "development") {
    return null;
  }
  return <VercelToolbar />;
}
