import type { ReactNode } from "react";

export interface PageHeaderProps {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  className?: string;
  titleClassName?: string;
  subtitleClassName?: string;
  actionsClassName?: string;
}

/**
 * Headless page heading. Three slots: title (required), subtitle, actions.
 * Layout shape (title+subtitle on the left, actions on the right) is owned
 * here; downstream layers contribute spacing, type ramp, and color.
 *
 * `title` accepts any ReactNode (text, spans, icon+text composition, etc.)
 * and is always rendered inside this component's `<h1>`. Do NOT pass an
 * `<h1>` element as `title` — that would produce nested headings, which
 * is invalid HTML semantics.
 */
export function PageHeader({
  title,
  subtitle,
  actions,
  className,
  titleClassName,
  subtitleClassName,
  actionsClassName,
}: PageHeaderProps) {
  return (
    <div className={className}>
      <div>
        <h1 className={titleClassName}>{title}</h1>
        {subtitle != null && <p className={subtitleClassName}>{subtitle}</p>}
      </div>
      {actions != null && <div className={actionsClassName}>{actions}</div>}
    </div>
  );
}
