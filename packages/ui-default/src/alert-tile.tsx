import { AlertTile as HeadlessAlertTile, type AlertTileProps as HeadlessAlertTileProps } from "@playaos/ui";

import { cn } from "./lib/cn.js";

export type AlertTileProps = HeadlessAlertTileProps;

const toneClasses: Record<NonNullable<AlertTileProps["tone"]>, string> = {
  warning: "bg-warning/10 text-warning",
  error: "bg-error/10 text-error",
  info: "bg-info/10 text-info",
  success: "bg-success/10 text-success",
};

export function AlertTile({
  className,
  bodyClassName,
  iconClassName,
  titleClassName,
  descriptionClassName,
  tone,
  ...props
}: AlertTileProps) {
  return (
    <HeadlessAlertTile
      className={cn("card bg-base-100 shadow transition-shadow hover:shadow-md", className)}
      bodyClassName={cn("card-body flex-row items-center gap-3 p-4", bodyClassName)}
      iconClassName={cn("rounded-lg p-2 [&_svg]:h-5 [&_svg]:w-5", toneClasses[tone], iconClassName)}
      titleClassName={cn("block font-semibold text-sm", titleClassName)}
      descriptionClassName={cn("block text-base-content/60 text-xs", descriptionClassName)}
      tone={tone}
      {...props}
    />
  );
}
