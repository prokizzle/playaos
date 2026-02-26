"use client";

import { useEffect, useState } from "react";

import { useRouter } from "next/navigation";

import { loadStoryblokBridge, useStoryblokBridge } from "@storyblok/react";

/**
 * When the page is loaded inside Storyblok's Visual Editor (iframe with _storyblok in URL),
 * activate the bridge so save/publish refreshes the preview.
 * useStoryblokBridge(id, callback, options) — callback is called when story updates.
 * Uses router.refresh() to re-fetch server data without a full page reload,
 * preserving scroll position and client state.
 */
export function StoryblokBridge({ storyId, children }: { storyId: number; children: React.ReactNode }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) return <>{children}</>;
  return <StoryblokBridgeInner storyId={storyId}>{children}</StoryblokBridgeInner>;
}

function StoryblokBridgeInner({ storyId, children }: { storyId: number; children: React.ReactNode }) {
  const router = useRouter();
  useStoryblokBridge(storyId, () => {
    router.refresh();
  });
  useEffect(() => {
    if (window.location.search.includes("_storyblok")) {
      loadStoryblokBridge?.();
    }
  }, []);
  return <>{children}</>;
}
