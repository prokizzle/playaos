import type { HTMLAttributes, ReactNode } from "react";

export type CardVariant = "default" | "danger";

export interface CardProps extends Omit<HTMLAttributes<HTMLDivElement>, "title"> {
  /** Card title rendered in the header band. */
  title?: ReactNode;
  /** Card subtitle rendered below the title. */
  subtitle?: ReactNode;
  /** Header-band action slot (right-aligned). */
  actions?: ReactNode;
  /** className applied to the outer card surface. */
  className?: string;
  /** className applied to the header band (only rendered when title/subtitle/actions present). */
  headerClassName?: string;
  /** className applied to the body wrapper. */
  bodyClassName?: string;
  /** className applied to the header `<h2>` title element. */
  titleClassName?: string;
  /** className applied to the header subtitle `<p>` element. */
  subtitleClassName?: string;
  /** className applied to the header actions wrapper. */
  actionsClassName?: string;
  /** Semantic surface variant for styled layers. */
  variant?: CardVariant;
  children?: ReactNode;
}

// `noPadding` lives only in the styled layers' extended props — the headless
// layer doesn't apply padding in the first place, so a flag there would be
// a silent no-op (and a misleading API surface). See `packages/ui-default/src/card.tsx`.

/**
 * Headless card with optional header band. Header is only rendered when
 * any of title/subtitle/actions is provided — keeps the markup tight when
 * the card is just a wrapper around content.
 *
 * Per-slot className props (`titleClassName`, `subtitleClassName`,
 * `actionsClassName`) match `PageHeader`'s shape so the default layer can
 * inject typography/spacing without forcing consumers to re-style. Without
 * these slots, Tailwind's preflight strips heading defaults and titles
 * render as unstyled body text — a regression vs the legacy `SectionCard`
 * pattern this component replaces.
 *
 * Replaces both `card` (whole-form wrapper) and `SectionCard` (titled
 * section) usages — same shape covers both because everything's optional.
 */
export function Card({
  title,
  subtitle,
  actions,
  className,
  headerClassName,
  bodyClassName,
  titleClassName,
  subtitleClassName,
  actionsClassName,
  variant = "default",
  children,
  ...rest
}: CardProps) {
  const hasHeader = title != null || subtitle != null || actions != null;
  const hasBody = children != null && children !== false;
  // `data-testid="card"` is a default that consumers can override (or omit
  // entirely) by passing their own `data-testid` through `...rest`. Listed
  // BEFORE the spread so explicit props win. Spreading also lets consumers
  // attach arbitrary `data-*`, `aria-*`, `id`, event handlers, etc. on the
  // root without forcing kit changes for every new use case.
  return (
    <div data-testid="card" data-variant={variant} {...rest} className={className}>
      {hasHeader && (
        <div className={headerClassName}>
          <div>
            {title != null && <h2 className={titleClassName}>{title}</h2>}
            {subtitle != null && <p className={subtitleClassName}>{subtitle}</p>}
          </div>
          {actions != null && <div className={actionsClassName}>{actions}</div>}
        </div>
      )}
      {hasBody && <div className={bodyClassName}>{children}</div>}
    </div>
  );
}
