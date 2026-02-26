"use client";

import { type ReactNode, useEffect } from "react";

import { getStoryblokApi } from "@/lib/storyblok";

export default function StoryblokProvider({ children }: { children: ReactNode }) {
  useEffect(() => {
    if (!process.env.NEXT_PUBLIC_STORYBLOK_CONTENT_API_ACCESS_TOKEN) return;
    getStoryblokApi();
  }, []);

  return children;
}
