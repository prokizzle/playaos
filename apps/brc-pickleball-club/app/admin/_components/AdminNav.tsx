"use client";

import { type ComponentType } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Calendar,
  CalendarClock,
  ClipboardList,
  Megaphone,
  ScrollText,
  Settings,
  TicketPercent,
  Users,
} from "lucide-react";

function cn(...classes: (string | false | undefined | null)[]) {
  return classes.filter(Boolean).join(" ");
}

interface NavSection {
  title: string;
  items: { href: string; label: string; icon: ComponentType<{ className?: string }> }[];
}

const sections: NavSection[] = [
  {
    title: "Members",
    items: [
      { href: "/admin/applications", label: "Applications", icon: ClipboardList },
      { href: "/admin/members", label: "Members", icon: Users },
    ],
  },
  {
    title: "Communications",
    items: [
      { href: "/admin/announcements", label: "Announcements", icon: Megaphone },
    ],
  },
  {
    title: "Operations",
    items: [
      { href: "/admin/shifts", label: "Shifts", icon: CalendarClock },
      { href: "/admin/scheduling", label: "Scheduling", icon: Calendar },
      { href: "/admin/givebutter", label: "Givebutter", icon: TicketPercent },
      { href: "/admin/audit", label: "Audit", icon: ScrollText },
    ],
  },
];

function sectionContainsPath(section: NavSection, pathname: string): boolean {
  return section.items.some((item) => pathname.startsWith(item.href));
}

export function AdminNav() {
  const pathname = usePathname();

  const activeSectionTitle = sections.find((s) => sectionContainsPath(s, pathname))?.title;
  const isSettingsActive = pathname.startsWith("/admin/settings");
  const radioName = "admin-nav-accordion";

  return (
    <nav key={activeSectionTitle ?? (isSettingsActive ? "settings" : "none")} className="flex flex-col">
      {sections.map((section) => {
        const isOpen = activeSectionTitle === section.title;

        return (
          <div key={section.title} className="collapse-arrow collapse rounded-none">
            <input type="radio" name={radioName} defaultChecked={isOpen} className="min-h-0" />
            <div className="collapse-title min-h-0 px-3 py-2 font-semibold text-base-content/50 text-sm uppercase tracking-wider">
              {section.title}
            </div>
            <div className="collapse-content px-0">
              <div className="flex flex-col gap-0.5">
                {section.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = pathname.startsWith(item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={cn(
                        "flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors",
                        isActive
                          ? "bg-primary text-primary-content"
                          : "text-base-content/60 hover:bg-base-200 hover:text-base-content",
                      )}
                    >
                      <Icon className="h-4 w-4" />
                      {item.label}
                    </Link>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })}

      {/* Settings */}
      <div className="collapse-arrow collapse rounded-none border-t">
        <input type="radio" name={radioName} defaultChecked={isSettingsActive} className="min-h-0" />
        <div className="collapse-title min-h-0 px-3 py-2 font-semibold text-base-content/50 text-sm uppercase tracking-wider">
          <Settings className="mr-2 inline h-4 w-4" />
          Settings
        </div>
        <div className="collapse-content px-0">
          <Link
            href="/admin/settings"
            className={cn(
              "flex items-center gap-3 rounded-lg px-3 py-2 pl-10 text-sm transition-colors",
              pathname === "/admin/settings"
                ? "bg-primary text-primary-content"
                : "text-base-content/60 hover:bg-base-200 hover:text-base-content",
            )}
          >
            Settings
          </Link>
        </div>
      </div>
    </nav>
  );
}
