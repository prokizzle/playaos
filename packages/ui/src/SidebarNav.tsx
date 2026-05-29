"use client";

import { type ComponentType, type ElementType, type ReactNode, useId } from "react";

export interface SidebarNavItem {
  href: string;
  label: string;
  icon?: ComponentType<{ className?: string }>;
  /** Generic role gate for the built-in userRoles fallback. Ignored when canAccess is provided. */
  requiredRoles?: string[];
  /** Active only on an exact path match (e.g. a dashboard root). Default: prefix match. */
  exact?: boolean;
  external?: boolean;
}

export interface SidebarNavSection {
  /** Omit for a flat, un-titled top-level group (no accordion). */
  title?: string;
  titleIcon?: ComponentType<{ className?: string }>;
  items: SidebarNavItem[];
  /** Render a top border above this section (e.g. a Settings group). */
  separated?: boolean;
}

export interface SidebarNavProps {
  sections: SidebarNavSection[];
  /** Current route path (consumer passes e.g. usePathname()). */
  currentPath: string;
  /** Per-item visibility policy. When provided, overrides userRoles/isSuperuser. */
  canAccess?: (item: SidebarNavItem) => boolean;
  /** Built-in fallback policy: an item with requiredRoles is shown if the user has one. */
  userRoles?: string[];
  isSuperuser?: boolean;
  /** Link element (default "a"). Apps inject next/link. */
  linkComponent?: ElementType;
  /** Fired on internal-link click (e.g. close the mobile drawer). */
  onNavigate?: () => void;
  /** Titled sections collapse into a DaisyUI accordion (default true). */
  accordion?: boolean;
  /** Rendered above the sections (e.g. a back link or org-name header). */
  header?: ReactNode;
}

const ITEM_CLASS = "flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors";
const ACTIVE = "bg-primary text-primary-content";
const INACTIVE = "text-base-content/60 hover:bg-base-200 hover:text-base-content";

function isItemActive(item: SidebarNavItem, currentPath: string): boolean {
  if (item.external) return false;
  return item.exact ? currentPath === item.href : currentPath === item.href || currentPath.startsWith(`${item.href}/`);
}

export function SidebarNav({
  sections,
  currentPath,
  canAccess,
  userRoles,
  isSuperuser = false,
  linkComponent,
  onNavigate,
  accordion = true,
  header,
}: SidebarNavProps) {
  const LinkEl = (linkComponent ?? "a") as ElementType;

  const allow =
    canAccess ??
    ((item: SidebarNavItem) => {
      if (isSuperuser) return true;
      // No policy at all (no canAccess, no userRoles, not a superuser): show everything.
      if (userRoles === undefined) return true;
      if (!item.requiredRoles || item.requiredRoles.length === 0) return true;
      return item.requiredRoles.some((r) => userRoles.includes(r));
    });

  const visible = sections.map((s) => ({ ...s, items: s.items.filter(allow) })).filter((s) => s.items.length > 0);

  const activeTitle = visible.find((s) => s.title && s.items.some((i) => isItemActive(i, currentPath)))?.title;
  // Per-instance accordion radio group: two SidebarNav instances on one page
  // must not share a radio name, or expanding one collapses the other.
  const radioName = useId();

  function renderItem(item: SidebarNavItem) {
    const active = isItemActive(item, currentPath);
    const Icon = item.icon;
    const className = `${ITEM_CLASS} ${active ? ACTIVE : INACTIVE}`;
    const linkProps = item.external
      ? { href: item.href, target: "_blank", rel: "noopener noreferrer", className }
      : { href: item.href, onClick: onNavigate, className };
    return (
      <LinkEl key={item.href} {...linkProps}>
        {Icon ? <Icon className="h-4 w-4" /> : null}
        {item.label}
      </LinkEl>
    );
  }

  return (
    // key on the active section re-inits the accordion's defaultChecked on route change
    <nav key={activeTitle ?? "none"} className="flex flex-col" aria-label="Sidebar">
      {header}
      {visible.map((section) => {
        if (!section.title) {
          return (
            <div
              key={`top-${section.items[0]?.href ?? ""}`}
              className={`flex flex-col gap-0.5${section.separated ? " mt-2 border-t pt-2" : ""}`}
            >
              {section.items.map(renderItem)}
            </div>
          );
        }
        const TitleIcon = section.titleIcon;
        const titleClass =
          "collapse-title min-h-0 px-3 py-2 font-semibold text-base-content/50 text-sm uppercase tracking-wider";
        if (!accordion) {
          return (
            <div key={section.title} className={`mt-2${section.separated ? " border-t pt-2" : ""}`}>
              <div className={titleClass}>
                {TitleIcon ? <TitleIcon className="mr-2 inline h-4 w-4" /> : null}
                {section.title}
              </div>
              <div className="flex flex-col gap-0.5">{section.items.map(renderItem)}</div>
            </div>
          );
        }
        const open = activeTitle === section.title;
        return (
          <div
            key={section.title}
            className={`collapse-arrow collapse mt-2 rounded-none${section.separated ? " border-t" : ""}`}
          >
            <input type="radio" name={radioName} defaultChecked={open} className="min-h-0" aria-label={section.title} />
            <div className={titleClass}>
              {TitleIcon ? <TitleIcon className="mr-2 inline h-4 w-4" /> : null}
              {section.title}
            </div>
            <div className="collapse-content px-0">
              <div className="flex flex-col gap-0.5">{section.items.map(renderItem)}</div>
            </div>
          </div>
        );
      })}
    </nav>
  );
}
