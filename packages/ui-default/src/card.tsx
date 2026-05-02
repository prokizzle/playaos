import { Card as HeadlessCard, type CardProps as HeadlessCardProps } from "@playaos/ui";

import { cn } from "./lib/cn.js";

export interface CardProps extends HeadlessCardProps {
  /**
   * When true, the body wrapper does NOT receive `card-body` padding —
   * useful when the card holds a flush `<table>`. Lives only at this layer
   * (not in the headless props) because padding is a styling concern, and
   * the headless layer applies no padding.
   */
  noPadding?: boolean;
}

/**
 * DaisyUI-styled card. Replaces both the inline `card bg-base-100 shadow`
 * and the portal's `SectionCard` atom — same shape covers both because the
 * header band is conditional and `noPadding` is supported for flush content
 * (e.g., a card holding a `<table>`).
 *
 * Default classes for the header slots match the legacy `SectionCard` pattern
 * so the migration is pixel-identical: `<h2>` gets `font-semibold text-lg`,
 * subtitle gets `text-base-content/60 text-sm`, actions wrapper gets
 * `flex gap-2`. Tailwind's preflight strips heading defaults, so without
 * these the title would render as unstyled body text.
 */
export function Card({
  className,
  headerClassName,
  bodyClassName,
  titleClassName,
  subtitleClassName,
  actionsClassName,
  noPadding,
  title,
  subtitle,
  actions,
  children,
}: CardProps) {
  return (
    <HeadlessCard
      className={cn("card bg-base-100 shadow", className)}
      headerClassName={cn("flex items-center justify-between border-base-300 border-b px-6 py-4", headerClassName)}
      bodyClassName={cn(noPadding ? undefined : "card-body", bodyClassName)}
      titleClassName={cn("font-semibold text-lg", titleClassName)}
      subtitleClassName={cn("text-base-content/60 text-sm", subtitleClassName)}
      actionsClassName={cn("flex gap-2", actionsClassName)}
      title={title}
      subtitle={subtitle}
      actions={actions}
    >
      {children}
    </HeadlessCard>
  );
}
