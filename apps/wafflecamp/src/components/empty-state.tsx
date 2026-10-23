import Link from "next/link";

import { cn } from "@/lib/utils";

type EmptyStateAction =
  | { label: string; href: string; onClick?: never }
  | { label: string; href?: never; onClick: () => void };

interface EmptyStateProps {
  emoji?: string;
  title: string;
  description?: string;
  action?: EmptyStateAction;
  className?: string;
}

/**
 * Consistent empty state display with optional emoji, description, and CTA.
 * Use for tables, lists, and sections that can have zero items.
 */
export const EmptyState = ({ emoji, title, description, action, className }: EmptyStateProps) => {
  return (
    <div className={cn("py-12 text-center", className)}>
      {emoji && <div className="mb-3 text-4xl">{emoji}</div>}
      <p className="font-medium text-base-content/70">{title}</p>
      {description && <p className="mt-1 text-base-content/60 text-sm">{description}</p>}
      {action && (
        <div className="mt-4">
          {action.href ? (
            <Link href={action.href} className="btn btn-primary btn-sm">
              {action.label}
            </Link>
          ) : (
            <button type="button" className="btn btn-primary btn-sm" onClick={action.onClick}>
              {action.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
