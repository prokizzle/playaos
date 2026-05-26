import type { HTMLAttributes, ReactNode } from "react";

export type BadgeTone = "neutral" | "ghost" | "success" | "warning" | "error" | "info" | "primary" | "secondary";
export type BadgeSize = "xs" | "sm" | "md";

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  size?: BadgeSize;
  children: ReactNode;
}

export function Badge({ tone = "neutral", size = "md", children, ...rest }: BadgeProps) {
  return (
    <span data-tone={tone} data-size={size} {...rest}>
      {children}
    </span>
  );
}
