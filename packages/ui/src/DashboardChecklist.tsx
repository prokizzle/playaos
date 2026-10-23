import type { ReactNode } from "react";

export interface DashboardChecklistItem {
  id: string;
  label: string;
  description?: string;
  status: "complete" | "pending" | "incomplete";
  href?: string;
  actionLabel?: string;
  external?: boolean;
}
export interface DashboardChecklistSection {
  id: string;
  title: string;
  items: DashboardChecklistItem[];
}
export interface DashboardChecklistProps {
  items: DashboardChecklistItem[];
  /** Hide status icons and screen-reader status text for optional suggestions. Defaults to true. */
  showStatus?: boolean;
  className?: string;
  itemClassName?: string;
  labelClassName?: string;
  completeClassName?: string;
  completeDescriptionClassName?: string;
  descriptionClassName?: string;
  actionClassName?: string;
  renderStatus?: (status: DashboardChecklistItem["status"]) => ReactNode;
}
/** Presents supplied statuses in supplied order; eligibility and gate selection stay with the API/host. */
export function DashboardChecklist({
  items,
  showStatus = true,
  className,
  itemClassName,
  labelClassName,
  completeClassName,
  completeDescriptionClassName,
  descriptionClassName,
  actionClassName,
  renderStatus,
}: DashboardChecklistProps) {
  return (
    <ul className={className}>
      {items.map((item) => (
        <li key={item.id} className={itemClassName}>
          {showStatus && <span aria-hidden="true">{renderStatus?.(item.status)}</span>}
          <div className="min-w-0 flex-1">
            <span
              className={[labelClassName, item.status === "complete" ? completeClassName : undefined]
                .filter(Boolean)
                .join(" ")}
            >
              {item.label}
            </span>
            {showStatus && (
              <span className="sr-only">
                {" "}
                — {item.status === "incomplete" ? "Incomplete" : item.status === "pending" ? "Pending" : "Complete"}
              </span>
            )}
            {item.description && (
              <p
                className={
                  item.status === "complete"
                    ? (completeDescriptionClassName ?? descriptionClassName)
                    : descriptionClassName
                }
              >
                {item.description}
              </p>
            )}
          </div>
          {item.status !== "complete" && item.href && (
            <a
              href={item.href}
              className={actionClassName}
              target={item.external ? "_blank" : undefined}
              rel={item.external ? "noopener noreferrer" : undefined}
            >
              {item.actionLabel ?? "Complete"}
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}
