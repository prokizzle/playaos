"use client";

import { useEffect, useRef } from "react";

import { usePathname, useRouter, useSearchParams } from "next/navigation";

/**
 * Refresh shared layouts when soft navigation changes event context: `?eventId=`, and on /member/*
 * also `?year=` (playa-0i3qp.11.124). Admin pages use `?year=` as their own filter, so it is not tracked there.
 * The key keeps each parameter's presence and every value: an absent `year` uses the cookie while an
 * empty one clears it, and a repeated value must re-run the layout's malformed-selection check.
 */
export function EventContextRouteRefresh() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tracked = (name: string) => (searchParams.has(name) ? searchParams.getAll(name) : null);
  const router = useRouter();
  const routeContext = JSON.stringify([
    pathname,
    tracked("eventId"),
    pathname.startsWith("/member") ? tracked("year") : null,
  ]);
  const previousRouteContext = useRef(routeContext);

  useEffect(() => {
    if (previousRouteContext.current === routeContext) return;
    previousRouteContext.current = routeContext;
    router.refresh();
  }, [routeContext, router]);

  return null;
}
