import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

interface SectionCardProps {
  title?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Remove card-body padding — use for tables and other edge-to-edge content */
  noPadding?: boolean;
}

export function SectionCard({ title, actions, children, className, noPadding }: SectionCardProps) {
  return (
    <div className={cn("card border border-base-300 bg-base-100 shadow-sm", className)}>
      {(title || actions) && (
        <div className="flex items-center justify-between border-base-300 border-b px-6 py-4">
          {title && <h2 className="font-semibold text-lg">{title}</h2>}
          {actions && <div className="flex gap-2">{actions}</div>}
        </div>
      )}
      <div className={cn(noPadding ? undefined : "card-body")}>{children}</div>
    </div>
  );
}
