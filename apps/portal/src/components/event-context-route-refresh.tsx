"use client";

import { useEffect, useRef } from "react";

import { usePathname, useRouter, useSearchParams } from "next/navigation";

/** Refresh shared layouts when soft navigation changes event context. */
export function EventContextRouteRefresh() {
  const pathname = usePathname();
  const eventId = useSearchParams().get("eventId");
  const router = useRouter();
  const routeContext = `${pathname}?eventId=${eventId ?? ""}`;
  const previousRouteContext = useRef(routeContext);

  useEffect(() => {
    if (previousRouteContext.current === routeContext) return;
    previousRouteContext.current = routeContext;
    router.refresh();
  }, [routeContext, router]);

  return null;
}
