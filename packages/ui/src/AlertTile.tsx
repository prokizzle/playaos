import {
  type AnchorHTMLAttributes,
  type ButtonHTMLAttributes,
  cloneElement,
  createElement,
  type ElementType,
  isValidElement,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from "react";

export type AlertTileTone = "warning" | "error" | "info" | "success";

type AlertTileBaseProps = {
  icon?: ReactNode | ElementType<{ className?: string; "aria-hidden"?: boolean }>;
  tone: AlertTileTone;
  title: ReactNode;
  description?: ReactNode;
  className?: string;
  bodyClassName?: string;
  iconClassName?: string;
  titleClassName?: string;
  descriptionClassName?: string;
};

type AlertTileSlotChildProps = {
  className?: string;
  children?: ReactNode;
  onClick?: (event: MouseEvent<HTMLElement>) => void;
  "data-testid"?: string;
  "data-tone"?: AlertTileTone;
};

type AlertTileAnchorProps = AlertTileBaseProps &
  Omit<AnchorHTMLAttributes<HTMLAnchorElement>, keyof AlertTileBaseProps> & {
    asChild?: false;
    children?: ReactNode;
    href: string;
  };

type AlertTileButtonProps = AlertTileBaseProps &
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, keyof AlertTileBaseProps | "href"> & {
    asChild?: false;
    children?: ReactNode;
    href?: undefined;
  };

type AlertTileSlotProps = AlertTileBaseProps &
  Omit<AnchorHTMLAttributes<HTMLAnchorElement>, keyof AlertTileBaseProps> & {
    asChild: true;
    children: ReactElement<AlertTileSlotChildProps>;
  };

export type AlertTileProps = AlertTileAnchorProps | AlertTileButtonProps | AlertTileSlotProps;

function isAnchorAlertTileProps(props: AlertTileProps): props is AlertTileAnchorProps {
  return props.asChild !== true && props.href != null;
}

export function AlertTile(props: AlertTileProps) {
  const {
    icon,
    tone,
    title,
    description = "View →",
    asChild = false,
    className,
    bodyClassName,
    iconClassName,
    titleClassName,
    descriptionClassName,
  } = props;
  const renderedIcon =
    icon != null &&
    !isValidElement(icon) &&
    (typeof icon === "function" || (typeof icon === "object" && "$$typeof" in icon))
      ? createElement(icon as ElementType<{ className?: string; "aria-hidden"?: boolean }>, { "aria-hidden": true })
      : icon;
  const defaultContent = (
    <div data-testid="alert-tile-body" className={bodyClassName}>
      {renderedIcon != null && (
        <span data-testid="alert-tile-icon" className={iconClassName}>
          {renderedIcon}
        </span>
      )}
      <span>
        <span className={titleClassName}>{title}</span>
        {description != null && <span className={descriptionClassName}> {description}</span>}
      </span>
    </div>
  );
  const content = asChild ? defaultContent : (props.children ?? defaultContent);

  if (props.asChild) {
    const {
      asChild: _asChild,
      children: _children,
      icon: _icon,
      tone: _tone,
      title: _title,
      description: _description,
      className: _className,
      bodyClassName: _bodyClassName,
      iconClassName: _iconClassName,
      titleClassName: _titleClassName,
      descriptionClassName: _descriptionClassName,
      href,
      onClick,
      ...slotProps
    } = props;
    const child = props.children;
    const childOnClick = child.props.onClick;
    const slotOnClick = onClick as ((event: MouseEvent<HTMLElement>) => void) | undefined;
    const mergedOnClick =
      onClick == null && childOnClick == null
        ? undefined
        : (event: MouseEvent<HTMLElement>) => {
            childOnClick?.(event);
            if (!event.defaultPrevented) {
              slotOnClick?.(event);
            }
          };
    return cloneElement(child, {
      ...slotProps,
      ...(href != null ? { href } : {}),
      "data-testid": "alert-tile",
      "data-tone": tone,
      className: [className, child.props.className].filter(Boolean).join(" ") || undefined,
      onClick: mergedOnClick,
      children: content,
    });
  }

  if (isAnchorAlertTileProps(props)) {
    const {
      asChild: _asChild,
      children: _children,
      icon: _icon,
      tone: _tone,
      title: _title,
      description: _description,
      className: _className,
      bodyClassName: _bodyClassName,
      iconClassName: _iconClassName,
      titleClassName: _titleClassName,
      descriptionClassName: _descriptionClassName,
      href,
      ...anchorProps
    } = props;
    return (
      <a data-testid="alert-tile" data-tone={tone} className={className} href={href} {...anchorProps}>
        {content}
      </a>
    );
  }

  const {
    asChild: _asChild,
    children: _children,
    icon: _icon,
    tone: _tone,
    title: _title,
    description: _description,
    className: _className,
    bodyClassName: _bodyClassName,
    iconClassName: _iconClassName,
    titleClassName: _titleClassName,
    descriptionClassName: _descriptionClassName,
    type,
    ...buttonProps
  } = props;

  return (
    <button data-testid="alert-tile" data-tone={tone} className={className} type={type ?? "button"} {...buttonProps}>
      {content}
    </button>
  );
}
