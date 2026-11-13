"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { hrefWithLinkSelection, selectEvent } from "@/lib/playaos/event-selection";
import { Backpack, Calendar, CreditCard, FileText, House, ScrollText, UserCircle, Users } from "lucide-react";

function cn(...classes: (string | false | undefined | null)[]) {
  return classes.filter(Boolean).join(" ");
}

interface NavSection {
  title: string;
  items: { href: string; label: string; icon: React.ComponentType<{ className?: string }> }[];
}

const sections: NavSection[] = [
  {
    title: "Portal",
    items: [{ href: "/member", label: "Home", icon: House }],
  },
  {
    title: "My Camp",
    items: [
      { href: "/member/profile", label: "Profile", icon: UserCircle },
      { href: "/member/onboarding", label: "Camp preparation", icon: FileText },
      { href: "/member/dues", label: "Dues", icon: CreditCard },
      { href: "/member/shifts", label: "Shifts", icon: Calendar },
      { href: "/member/packing", label: "Packing", icon: Backpack },
      { href: "/member/waivers", label: "Waivers", icon: FileText },
      { href: "/member/documents", label: "Documents", icon: ScrollText },
      { href: "/member/directory", label: "Directory", icon: Users },
    ],
  },
];

/** The pages that read the event selection (ADR-132): a link selection in force is kept on the way there. */
const SELECTION_PAGES = new Set(["/member", "/member/onboarding"]);

function sectionContainsPath(section: NavSection, pathname: string): boolean {
  return section.items.some((item) =>
    item.href === "/member" ? pathname === item.href : pathname.startsWith(item.href),
  );
}

export function MemberNav() {
  const pathname = usePathname();
  // Only the URL's selection: a remembered one needs nothing, since a bare link already reads the cookie.
  const linkSelection = selectEvent(useSearchParams(), undefined);
  const activeSectionTitle = sections.find((s) => sectionContainsPath(s, pathname))?.title;
  const radioName = "member-nav-accordion";

  return (
    <nav key={activeSectionTitle ?? "none"} className="flex flex-col">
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
                  const isActive = item.href === "/member" ? pathname === "/member" : pathname.startsWith(item.href);
                  return (
                    <Link
                      key={item.href}
                      href={SELECTION_PAGES.has(item.href) ? hrefWithLinkSelection(item.href, linkSelection) : item.href}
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
    </nav>
  );
}
