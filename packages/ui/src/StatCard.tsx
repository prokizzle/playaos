import { createElement, type ElementType, type HTMLAttributes, isValidElement, type ReactNode } from "react";

export type StatCardVariant = "default" | "success" | "warning" | "error" | "info";

export interface StatCardProps extends HTMLAttributes<HTMLDivElement> {
  icon?: ReactNode | ElementType<{ className?: string; "aria-hidden"?: boolean }>;
  label: ReactNode;
  value: ReactNode;
  sub?: ReactNode;
  variant?: StatCardVariant;
  className?: string;
  bodyClassName?: string;
  iconClassName?: string;
  labelClassName?: string;
  valueClassName?: string;
  subClassName?: string;
}

export function StatCard({
  icon,
  label,
  value,
  sub,
  variant = "default",
  className,
  bodyClassName,
  iconClassName,
  labelClassName,
  valueClassName,
  subClassName,
  ...rest
}: StatCardProps) {
  const renderedIcon =
    icon != null &&
    !isValidElement(icon) &&
    (typeof icon === "function" || (typeof icon === "object" && "$$typeof" in icon))
      ? createElement(icon as ElementType<{ className?: string; "aria-hidden"?: boolean }>, { "aria-hidden": true })
      : icon;

  return (
    <div data-testid="stat-card" data-variant={variant} {...rest} className={className}>
      <div data-testid="stat-card-body" className={bodyClassName}>
        <div>
          {renderedIcon != null && (
            <span data-testid="stat-card-icon" className={iconClassName}>
              {renderedIcon}
            </span>
          )}
          <span className={labelClassName}>{label}</span>
        </div>
        <p className={valueClassName}>{value}</p>
        {sub != null && <p className={subClassName}>{sub}</p>}
      </div>
    </div>
  );
}
