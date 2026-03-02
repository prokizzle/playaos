"use client";

import { useTransition } from "react";

import { useIsPresentationTool } from "next-sanity/hooks";

import { disableDraftMode } from "@/app/actions/draft-mode";

/**
 * Renders a floating button to exit Sanity draft/preview mode.
 * Hidden when the page is displayed inside Sanity Presentation tool
 * (the tool manages draft mode itself).
 */
export function DisableDraftMode() {
  const [pending, startTransition] = useTransition();
  const isPresentationTool = useIsPresentationTool();

  // Inside Presentation tool the draft mode lifecycle is managed by the tool.
  if (isPresentationTool) {
    return null;
  }

  return (
    <button
      type="button"
      className="fixed right-4 bottom-4 z-50 rounded-full bg-neutral px-4 py-2 font-medium text-neutral-content text-sm shadow-lg transition-opacity hover:opacity-90"
      onClick={() => startTransition(() => disableDraftMode())}
    >
      {pending ? "Exiting preview…" : "Exit preview mode"}
    </button>
  );
}
