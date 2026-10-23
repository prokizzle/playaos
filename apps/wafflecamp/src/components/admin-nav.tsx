"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { ExternalLink, Settings } from "lucide-react";

import { isNavItemActive, navSections, sectionContainsPath, settingsItems } from "@/lib/admin-nav-data";
import type { AdminRole } from "@/lib/auth/abilities";
import { navForBackend } from "@/lib/playaos/nav";
import { cn } from "@/lib/utils";

interface AdminNavProps {
  adminRoles: AdminRole[];
  isFullAdmin?: boolean; // true for admin role, false for role-based access only
  /** PlayaOS portal origin under `PLAYAOS_BACKEND=playaos`; omitted/null on legacy. */
  portalOrigin?: string | null;
}

/** Link-outs (ADR-103) open the PlayaOS portal in a new tab, like the member nav's external links. */
function externalProps(external: boolean | undefined) {
  return external ? { target: "_blank", rel: "noopener noreferrer" } : {};
}

export function AdminNav({ adminRoles, isFullAdmin = false, portalOrigin = null }: AdminNavProps) {
  const pathname = usePathname();

  // Filter items based on required roles
  // - Full admins see everything unconditionally
  // - Role-limited users see unrestricted items + items matching their roles
  const canSeeItem = (requiredRoles?: AdminRole[]) => {
    if (isFullAdmin) return true;
    return !requiredRoles || requiredRoles.some((role) => adminRoles.includes(role));
  };

  // Filter sections to only include those with visible items
  const visibleSections = navSections
    .map((section) => ({
      ...section,
      items: navForBackend(section.items, portalOrigin).filter((item) => canSeeItem(item.requiredRoles)),
    }))
    .filter((section) => section.items.length > 0);

  const visibleSettingsItems = navForBackend(settingsItems, portalOrigin).filter((item) =>
    canSeeItem(item.requiredRoles),
  );

  // Determine which section is active based on pathname
  const activeSectionTitle = visibleSections.find((s) => sectionContainsPath(s, pathname))?.title;
  const isSettingsActive = pathname.startsWith("/admin/settings");

  // Shared radio group name for exclusive accordion behavior
  const radioName = "admin-nav-accordion";

  return (
    <nav key={activeSectionTitle ?? (isSettingsActive ? "settings" : "none")} className="flex flex-col">
      {visibleSections.map((section) => {
        const siblingHrefs = section.items.map((item) => item.href);

        // Top-level items (no title) render without accordion
        if (!section.title) {
          return (
            <div key="top" className="flex flex-col gap-0.5">
              {section.items.map((item) => {
                const Icon = item.icon;
                const isActive = isNavItemActive(pathname, item.href, siblingHrefs);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    {...externalProps(item.external)}
                    className={cn(
                      "flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors",
                      isActive
                        ? "bg-primary text-primary-content"
                        : "text-base-content/60 hover:bg-base-200 hover:text-base-content",
                    )}
                  >
                    <Icon className="h-4 w-4" />
                    {item.label}
                    {item.external && <ExternalLink className="ml-auto h-3 w-3 opacity-50" />}
                  </Link>
                );
              })}
            </div>
          );
        }

        const isOpen = activeSectionTitle === section.title;

        return (
          <div key={section.title} className="collapse-arrow collapse mt-2 rounded-none">
            <input type="radio" name={radioName} defaultChecked={isOpen} className="min-h-0" />
            <div className="collapse-title min-h-0 px-3 py-2 font-semibold text-base-content/50 text-sm uppercase tracking-wider">
              {section.title}
            </div>
            <div className="collapse-content px-0">
              <div className="flex flex-col gap-0.5">
                {section.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = isNavItemActive(pathname, item.href, siblingHrefs);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      {...externalProps(item.external)}
                      className={cn(
                        "flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors",
                        isActive
                          ? "bg-primary text-primary-content"
                          : "text-base-content/60 hover:bg-base-200 hover:text-base-content",
                      )}
                    >
                      <Icon className="h-4 w-4" />
                      {item.label}
                      {item.external && <ExternalLink className="ml-auto h-3 w-3 opacity-50" />}
                    </Link>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })}

      {/* Settings Section */}
      {visibleSettingsItems.length > 0 && (
        <div className="collapse-arrow collapse mt-2 rounded-none border-t">
          <input type="radio" name={radioName} defaultChecked={isSettingsActive} className="min-h-0" />
          <div className="collapse-title min-h-0 px-3 py-2 font-semibold text-base-content/50 text-sm uppercase tracking-wider">
            <Settings className="mr-2 inline h-4 w-4" />
            Settings
          </div>
          <div className="collapse-content px-0">
            {visibleSettingsItems.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                {...externalProps(item.external)}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2 pl-10 text-sm transition-colors",
                  pathname === item.href
                    ? "bg-primary text-primary-content"
                    : "text-base-content/60 hover:bg-base-200 hover:text-base-content",
                )}
              >
                {item.label}
                {item.external && <ExternalLink className="ml-auto h-3 w-3 opacity-50" />}
              </Link>
            ))}
          </div>
        </div>
      )}
    </nav>
  );
}
