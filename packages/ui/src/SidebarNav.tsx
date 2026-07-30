"use client";

import { type ElementType, useId } from "react";

import {
  createSidebarAccessPredicate,
  isItemActive,
  selectActiveSectionTitle,
  selectVisibleSections,
} from "./SidebarNav.selectors";
import type { SidebarNavItem, SidebarNavProps } from "./SidebarNav.types";

export type { SidebarNavItem, SidebarNavProps, SidebarNavSection } from "./SidebarNav.types";

const ITEM_CLASS = "flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors";
const ACTIVE = "bg-primary text-primary-content";
const INACTIVE = "text-base-content/60 hover:bg-base-200 hover:text-base-content";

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
  const allow = createSidebarAccessPredicate({ canAccess, userRoles, isSuperuser });
  const visible = selectVisibleSections(sections, allow);
  const activeTitle = selectActiveSectionTitle(visible, currentPath);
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
    // Falsy counts render nothing — a "0" badge is noise, and most items never set the field.
    const badge = item.badgeCount ? (
      <span data-testid={`nav-badge-${item.href}`} className="badge badge-primary badge-sm ml-auto">
        {item.badgeCount > 99 ? "99+" : item.badgeCount}
        {/* The bare number is ambiguous read aloud ("Notifications, 3"). Visually-hidden text
            rather than aria-label: a <span> has role=generic, which does not support naming. */}
        <span className="sr-only"> unread</span>
      </span>
    ) : null;
    return (
      <LinkEl key={item.href} {...linkProps}>
        {Icon ? <Icon className="h-4 w-4" /> : null}
        {item.label}
        {badge}
      </LinkEl>
    );
  }

  return (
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
            <div key={section.title} className={`mt-2${section.separated ? "border-t pt-2" : ""}`}>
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
            className={`collapse-arrow collapse mt-2 rounded-none${section.separated ? "border-t" : ""}`}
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
