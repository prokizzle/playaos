"use client";

import { type JSX, type MouseEvent, useCallback, useEffect } from "react";

export interface SectionIndexItem {
  id: string;
  label: string;
  alertCount?: number;
}

function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function openAndScrollTo(id: string): void {
  const el = document.getElementById(id);
  if (el instanceof HTMLDetailsElement) {
    el.open = true;
  }
  el?.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" });
}

/**
 * Sticky in-page index with per-section alert counts (PLA-1118). Following a
 * link opens the matching collapsed `<details>` so the drill table is visible
 * after the jump.
 */
export function StickySectionIndex({ sections }: { sections: SectionIndexItem[] }): JSX.Element {
  const openHashTarget = useCallback(() => {
    const hashId = window.location.hash.replace(/^#/, "");
    if (hashId && sections.some((section) => section.id === hashId)) {
      openAndScrollTo(hashId);
    }
  }, [sections]);

  useEffect(() => {
    openHashTarget();
    window.addEventListener("hashchange", openHashTarget);
    return () => window.removeEventListener("hashchange", openHashTarget);
  }, [openHashTarget]);

  const handleClick = useCallback((event: MouseEvent<HTMLAnchorElement>, id: string) => {
    event.preventDefault();
    openAndScrollTo(id);
    window.history.replaceState(null, "", `#${id}`);
  }, []);

  return (
    <nav
      aria-label="On this page"
      className="sticky top-16 z-30 -mx-4 border-base-300 border-b bg-base-100/95 px-4 py-2 backdrop-blur md:-mx-8 md:px-8"
    >
      <ul className="flex gap-1 overflow-x-auto">
        {sections.map((section) => {
          const count = section.alertCount ?? 0;
          return (
            <li key={section.id} className="shrink-0">
              <a
                href={`#${section.id}`}
                className="btn btn-ghost btn-sm gap-1.5"
                onClick={(event) => handleClick(event, section.id)}
              >
                {section.label}
                {count > 0 ? <span className="badge badge-warning badge-sm tabular-nums">{count}</span> : null}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
