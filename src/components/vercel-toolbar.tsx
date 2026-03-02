"use client";

import type React from "react";

import { VercelToolbar } from "@vercel/toolbar/next";
import { VisualEditing } from "next-sanity/visual-editing";

/**
 * Injects the Vercel Toolbar + Visual Editing overlays in development so you
 * can use Edit Mode (Sanity Visual Editing) locally. On Vercel preview/production
 * the toolbar is injected automatically by the platform; Visual Editing overlays
 * are handled by the root layout when draft mode is enabled (avoiding duplicates).
 */
export function VercelToolbarInject(): React.ReactElement | null {
  if (process.env.NODE_ENV !== "development") {
    return null;
  }
  return (
    <>
      <VisualEditing />
      <VercelToolbar />
    </>
  );
}
