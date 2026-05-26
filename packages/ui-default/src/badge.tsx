import { type BadgeProps, type BadgeSize, type BadgeTone, Badge as HeadlessBadge } from "@playaos/ui";

import { cn } from "./lib/cn.js";

const TONE_CLASS = {
  neutral: "badge-neutral",
  ghost: "badge-ghost",
  success: "badge-success",
  warning: "badge-warning",
  error: "badge-error",
  info: "badge-info",
  primary: "badge-primary",
  secondary: "badge-secondary",
} as const satisfies Record<BadgeTone, string>;

const SIZE_CLASS = {
  xs: "badge-xs",
  sm: "badge-sm",
  md: "",
} as const satisfies Record<BadgeSize, string>;

export type { BadgeProps, BadgeSize, BadgeTone } from "@playaos/ui";

export function Badge({ tone = "neutral", size = "md", className, ...props }: BadgeProps) {
  return (
    <HeadlessBadge
      tone={tone}
      size={size}
      className={cn("badge", TONE_CLASS[tone], SIZE_CLASS[size], className)}
      {...props}
    />
  );
}
