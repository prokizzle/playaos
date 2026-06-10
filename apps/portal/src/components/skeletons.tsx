import type { ReactElement } from "react";

/**
 * Reusable skeleton loading primitives for the admin portal.
 *
 * These match the standard admin page layout conventions:
 * - Pages use `space-y-6` for section spacing
 * - Cards use `card bg-base-100 shadow` with `card-body` padding
 * - Tables sit inside `overflow-x-auto`
 * - Stats grids use 2/3/6 column responsive layouts
 *
 * They are pure presentational Server Components (no `"use client"`) so they
 * can render as Suspense fallbacks without shipping client JS, and each root is
 * `aria-hidden` since the placeholder bars carry no meaning for screen readers.
 */

/** Clamp a caller-supplied repeat count to a safe non-negative integer. */
function safeCount(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;
}

export function PageSkeleton(): ReactElement {
  return (
    <div aria-hidden="true" className="animate-pulse space-y-6">
      <div className="space-y-2">
        <div className="h-8 w-48 rounded bg-base-200" />
        <div className="h-5 w-72 rounded bg-base-200" />
      </div>
      <CardSkeleton />
      <CardSkeleton />
    </div>
  );
}

export function PageHeaderSkeleton(): ReactElement {
  return (
    <div aria-hidden="true" className="animate-pulse space-y-2">
      <div className="h-8 w-48 rounded bg-base-200" />
      <div className="h-5 w-72 rounded bg-base-200" />
    </div>
  );
}

export function CardSkeleton(): ReactElement {
  return (
    <div aria-hidden="true" className="card animate-pulse bg-base-100 shadow">
      <div className="card-body space-y-4">
        <div className="h-5 w-32 rounded bg-base-200" />
        <div className="h-20 rounded bg-base-200" />
      </div>
    </div>
  );
}

export function TableSkeleton({ rows = 5 }: { rows?: number }): ReactElement {
  return (
    <div aria-hidden="true" className="animate-pulse space-y-2">
      <div className="h-10 rounded bg-base-200" />
      {Array.from({ length: safeCount(rows) }).map((_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: skeleton placeholder, no stable identity
        <div key={`row-skeleton-${i}`} className="h-12 rounded bg-base-200" />
      ))}
    </div>
  );
}

export function StatsRowSkeleton({ count = 4 }: { count?: number }): ReactElement {
  return (
    <div aria-hidden="true" className="grid animate-pulse grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
      {Array.from({ length: safeCount(count) }).map((_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: skeleton placeholder, no stable identity
        <div key={`stat-skeleton-${i}`} className="h-24 rounded-lg bg-base-200" />
      ))}
    </div>
  );
}

export function SectionSkeleton(): ReactElement {
  return (
    <div aria-hidden="true" className="animate-pulse space-y-4">
      <div className="h-6 w-48 rounded bg-base-200" />
      <div className="h-32 rounded-lg bg-base-200" />
    </div>
  );
}
