import { PageHeader as HeadlessPageHeader, type PageHeaderProps } from "@playaos/ui";

import { cn } from "./lib/cn.js";

export type { PageHeaderProps } from "@playaos/ui";

/**
 * DaisyUI-styled page header. Default-layer classes match the portal's
 * existing `<h1 className="font-bold text-2xl sm:text-3xl">` pattern so
 * a drop-in replacement renders pixel-identically.
 */
export function PageHeader({
  className,
  titleClassName,
  subtitleClassName,
  actionsClassName,
  ...rest
}: PageHeaderProps) {
  return (
    <HeadlessPageHeader
      className={cn("flex items-center justify-between gap-4", className)}
      titleClassName={cn("font-bold text-2xl sm:text-3xl min-w-0", titleClassName)}
      subtitleClassName={cn("text-base-content/60 text-sm sm:text-base", subtitleClassName)}
      actionsClassName={cn("flex shrink-0 gap-2", actionsClassName)}
      {...rest}
    />
  );
}
