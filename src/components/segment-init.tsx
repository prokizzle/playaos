"use client";

import { useEffect, useRef } from "react";

import { usePathname } from "next/navigation";

import { AnalyticsBrowser } from "@segment/analytics-next";

const writeKey = process.env.NEXT_PUBLIC_SEGMENT_WRITE_KEY;

const analytics = writeKey ? AnalyticsBrowser.load({ writeKey }) : null;

export { analytics };

export function SegmentInit() {
  const _pathname = usePathname();
  const initialPage = useRef(false);

  // Fire page() on client-side route changes (skip the first render — load() fires one automatically)
  useEffect(() => {
    if (!analytics) return;
    if (!initialPage.current) {
      initialPage.current = true;
      return;
    }
    analytics.page();
  }, []);

  return null;
}
