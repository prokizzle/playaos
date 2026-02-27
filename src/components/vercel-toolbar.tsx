"use client";

import type React from "react";

import { VercelToolbar } from "@vercel/toolbar/next";
import { VisualEditing } from "next-sanity/visual-editing";

/**
 * Injects the Vercel Toolbar in development so you can use Edit Mode (Sanity Visual Editing)
 * and other toolbar features locally. On Vercel preview/production, the toolbar is
 * automatically injected by the platform when the project is linked.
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
