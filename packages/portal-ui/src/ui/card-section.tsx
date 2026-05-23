import type { ReactNode } from "react";

import { cn } from "../lib/utils";

interface CardSectionProps {
  title?: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  noPadding?: boolean;
}

export function CardSection({ title, subtitle, actions, children, className, noPadding }: CardSectionProps) {
  return (
    <div className={cn("card bg-base-100 shadow", className)}>
      {(title || subtitle || actions) && (
        <div className="flex items-center justify-between border-base-300 border-b px-6 py-4">
          <div>
            {title && <h2 className="font-semibold text-lg">{title}</h2>}
            {subtitle && <p className="text-base-content/60 text-sm">{subtitle}</p>}
          </div>
          {actions && <div className="flex gap-2">{actions}</div>}
        </div>
      )}
      <div className={cn(noPadding ? undefined : "card-body")}>{children}</div>
    </div>
  );
}
