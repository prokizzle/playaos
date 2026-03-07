import { cn } from "@/lib/utils";

interface SectionCardProps {
  title?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  /** Remove card-body padding — use for tables and other edge-to-edge content */
  noPadding?: boolean;
}

export function SectionCard({ title, actions, children, className, noPadding }: SectionCardProps) {
  return (
    <div className="card bg-base-100 shadow-sm">
      {(title || actions) && (
        <div className="flex items-center justify-between border-base-300 border-b px-6 py-4">
          {title && <h2 className="font-semibold text-lg">{title}</h2>}
          {actions && <div className="flex gap-2">{actions}</div>}
        </div>
      )}
      <div className={cn(noPadding ? "" : "card-body", className)}>{children}</div>
    </div>
  );
}
