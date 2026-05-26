import { StatCard as HeadlessStatCard, type StatCardProps as HeadlessStatCardProps } from "@playaos/ui";

import { cn } from "./lib/cn.js";

export type StatCardProps = HeadlessStatCardProps;

const variantClasses: Record<NonNullable<StatCardProps["variant"]>, string> = {
  default: "bg-base-100 shadow",
  success: "border border-success/30 bg-success/10",
  warning: "border border-warning/30 bg-warning/10",
  error: "border border-error/30 bg-error/10",
  info: "border border-info/30 bg-info/10",
};

export function StatCard({
  className,
  bodyClassName,
  iconClassName,
  labelClassName,
  valueClassName,
  subClassName,
  variant = "default",
  ...props
}: StatCardProps) {
  return (
    <HeadlessStatCard
      className={cn("card", variantClasses[variant], className)}
      bodyClassName={cn("card-body py-4", bodyClassName)}
      iconClassName={cn("[&_svg]:h-4 [&_svg]:w-4 [&_svg]:text-base-content/60", iconClassName)}
      labelClassName={cn("text-base-content/60 text-sm", labelClassName)}
      valueClassName={cn("font-bold text-2xl", valueClassName)}
      subClassName={cn("-mt-1 text-base-content/50 text-xs", subClassName)}
      variant={variant}
      {...props}
    />
  );
}
