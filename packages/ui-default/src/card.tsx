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
  /**
   * Header layout/padding variant.
   * - `"default"` (DaisyUI-aligned): `flex items-center justify-between`
   *   with asymmetric `px-6 py-4`. Pair with `actions` for a title/actions
   *   row.
   * - `"uniform"`: uniform `p-6` padding. The flex layout is dropped when
   *   no `actions` are present so a lone heading sits naturally without
   *   a forced row. Use this for full-form add/edit cards.
   */
  headerVariant?: "default" | "uniform";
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
  headerVariant = "default",
  variant = "default",
  title,
  subtitle,
  actions,
  children,
  ...rest
}: CardProps) {
  // Truthy check — JSX renders `false`/`null`/`undefined` as nothing, so
  // the common conditional pattern `actions={cond && <Button/>}` should
  // be treated as "no actions" when `cond` is false. `actions != null`
  // would mis-classify `false` as present and apply the flex layout.
  const hasActions = Boolean(actions);

  // For `uniform`, the flex pair-with-actions layout is only added when
  // actions are present — otherwise a lone heading would sit inside an
  // unnecessary `flex justify-between` row, leaving an awkward gap on
  // the right.
  const headerLayout =
    headerVariant === "uniform"
      ? hasActions
        ? "flex items-center justify-between border-base-300 border-b p-6"
        : "border-base-300 border-b p-6"
      : "flex items-center justify-between border-base-300 border-b px-6 py-4";

  return (
    <HeadlessCard
      className={cn("card bg-base-100 shadow", variant === "danger" && "border border-error shadow-sm", className)}
      headerClassName={cn(headerLayout, headerClassName)}
      bodyClassName={cn(noPadding ? undefined : "card-body", bodyClassName)}
      titleClassName={cn("font-semibold text-lg", variant === "danger" && "text-error", titleClassName)}
      subtitleClassName={cn("text-base-content/60 text-sm", subtitleClassName)}
      actionsClassName={cn("flex gap-2", actionsClassName)}
      variant={variant}
      title={title}
      subtitle={subtitle}
      actions={actions}
      {...rest}
    >
      {children}
    </HeadlessCard>
  );
}
