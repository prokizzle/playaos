import type { JSX, ReactNode } from "react";

import { cn } from "@playaos/ui-kit";

export interface CollapsibleSectionProps {
  id: string;
  title: string;
  alertCount?: number;
  children: ReactNode;
  noPadding?: boolean;
}

/**
 * Drill-down block collapsed by default (PLA-1118). Native `<details>` so
 * expand/collapse works without client JS; the sticky section index opens
 * the matching element when its hash is followed.
 */
export function CollapsibleSection({
  id,
  title,
  alertCount = 0,
  children,
  noPadding = false,
}: CollapsibleSectionProps): JSX.Element {
  return (
    <details id={id} className="collapse-arrow collapse scroll-mt-36 border border-base-300 bg-base-100 shadow">
      <summary className="collapse-title flex items-center gap-2 font-semibold text-lg">
        {title}
        {alertCount > 0 ? (
          <span className="badge badge-warning badge-sm font-normal tabular-nums">{alertCount}</span>
        ) : null}
      </summary>
      <div className={cn("collapse-content", noPadding && "!p-0")}>{children}</div>
    </details>
  );
}
