"use client";

import { useEffect, useRef, useState } from "react";

import { useRouter } from "next/navigation";

import { Command } from "cmdk";
import { Clock, Search, Settings } from "lucide-react";

import { allNavItems, settingsItems } from "@/lib/admin-nav-data";
import type { AdminRole } from "@/lib/auth/abilities";
import { type DispositionedNavItem, navForBackend } from "@/lib/playaos/nav";

interface CommandItem extends DispositionedNavItem {
  label: string;
  section: string;
  icon: React.ComponentType<{ className?: string }>;
  keywords: string[];
  requiredRoles?: AdminRole[];
}

/** Search keywords per href — this layer stays in the command palette, not the nav data. */
const keywordsByHref: Record<string, string[]> = {
  "/admin/dashboard": ["home", "overview", "hub"],
  "/admin/applications": ["apply", "applicants", "review", "submissions"],
  "/admin/members": ["people", "users", "roster", "directory"],
  "/admin/members/photos": ["photos", "avatars", "headshots", "export", "download", "zip"],
  "/admin/accounts": ["user accounts", "profiles", "login"],
  "/admin/member-tags": ["labels", "categories", "groups"],
  "/admin/payments": ["money", "transactions", "charges"],
  "/admin/dues": ["payments", "money", "fees", "billing"],
  "/admin/scholarships": ["financial aid", "grants", "assistance"],
  "/admin/shelters": ["housing", "tents", "rv", "structures", "camping"],
  "/admin/shifts": ["schedule", "calendar", "work", "volunteer"],
  "/admin/packing-list": ["gear", "bring", "essentials", "checklist"],
  "/admin/tickets": ["passes", "entry", "admission", "access"],
  "/admin/sap": ["sap", "early entry", "setup", "arrival"],
  "/admin/bikes": ["bicycles", "cycling", "transport", "fleet"],
  "/admin/documents": ["files", "forms", "paperwork", "agreements"],
  "/admin/email": ["messages", "send", "newsletter", "blast"],
  "/admin/notifications": ["alerts", "push", "announcements"],
  "/admin/contacts": ["address book", "people", "resend"],
  "/admin/meetings": ["events", "gatherings", "schedule"],
  "/admin/calendar": ["events", "schedule", "dates", "agenda"],
  "/admin/reports": ["analytics", "data", "statistics", "overview"],
  "/admin/reports/engagement": ["participation", "activity", "involvement"],
  "/admin/reports/readiness": ["preparation", "status", "progress", "checklist"],
  "/admin/headcounts": ["attendance", "numbers", "count", "people"],
  "/admin/headcounts/tshirts": ["sizes", "merch", "clothing", "swag"],
  "/admin/headcounts/arrivals": ["dates", "travel", "schedule", "coming"],
  "/admin/headcounts/dietary": ["allergies", "food", "restrictions", "diet"],
  "/admin/bookkeeping/active-year": ["current", "season", "year"],
  "/admin/bookkeeping/archive": ["history", "past", "previous", "old"],
  "/admin/bookkeeping/exports": ["download", "csv", "data", "spreadsheet"],
  "/admin/studio": ["cms", "content", "editor", "pages"],
  "/admin/settings": ["configuration", "admin", "system"],
  "/admin/settings/cron": ["scheduled", "jobs", "automation", "timers"],
  "/admin/settings/fees": ["rv", "pricing", "charges", "cost"],
  "/admin/settings/givebutter-widgets": ["donations", "payment", "fundraising"],
  "/admin/settings/dates": ["deadlines", "calendar", "milestones"],
  "/admin/settings/notifications": ["email", "preferences", "alerts", "shift coverage", "admin alerts"],
  "/admin/settings/scheduling": ["interviews", "booking", "appointments"],
  "/admin/settings/integrations": ["api", "connections", "third-party", "webhooks"],
  "/admin/settings/theme": ["appearance", "colors", "dark mode", "style"],
};

const commandItems: CommandItem[] = [
  // All nav items from the shared module
  ...allNavItems.map((item) => ({
    href: item.href,
    label: item.label,
    section: item.section,
    icon: item.icon,
    keywords: keywordsByHref[item.href] ?? [],
    requiredRoles: item.requiredRoles,
    playaos: item.playaos,
  })),
  // Settings items from the shared module
  ...settingsItems.map((item) => ({
    href: item.href,
    label: item.label,
    section: "Settings",
    icon: Settings,
    keywords: keywordsByHref[item.href] ?? [],
    requiredRoles: item.requiredRoles,
    playaos: item.playaos,
  })),
  // Settings items only in the command palette (not sidebar)
  {
    href: "/admin/settings",
    label: "Advanced Settings",
    section: "Settings",
    icon: Settings,
    keywords: keywordsByHref["/admin/settings"] ?? [],
  },
  {
    href: "/admin/settings/cron",
    label: "Cron & Reminders",
    section: "Settings",
    icon: Clock,
    keywords: keywordsByHref["/admin/settings/cron"] ?? [],
  },
];

/** Group items by section, preserving order. */
function groupBySection(items: CommandItem[]): Map<string, CommandItem[]> {
  const groups = new Map<string, CommandItem[]>();
  for (const item of items) {
    const existing = groups.get(item.section);
    if (existing) {
      existing.push(item);
    } else {
      groups.set(item.section, [item]);
    }
  }
  return groups;
}

interface CommandPaletteProps {
  adminRoles: AdminRole[];
  isFullAdmin: boolean;
  /** PlayaOS portal origin under `PLAYAOS_BACKEND=playaos`; omitted/null on legacy. */
  portalOrigin?: string | null;
}

export function CommandPalette({ adminRoles, isFullAdmin, portalOrigin = null }: CommandPaletteProps) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      // Don't hijack Cmd/Ctrl+K inside editors, textareas, or contentEditable
      const target = e.target as HTMLElement;
      const isEditable =
        target.tagName === "TEXTAREA" ||
        target.isContentEditable ||
        (target.tagName === "INPUT" && !target.closest("[cmdk-root]"));

      if ((e.metaKey || e.ctrlKey) && e.key === "k" && !isEditable) {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
      if (e.key === "Escape" && open) {
        e.preventDefault();
        setOpen(false);
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open]);

  // Focus the input when the modal opens
  useEffect(() => {
    if (open) {
      // Small delay to ensure modal is rendered
      const timer = setTimeout(() => inputRef.current?.focus(), 50);
      return () => clearTimeout(timer);
    }
  }, [open]);

  const canSeeItem = (requiredRoles?: AdminRole[]): boolean => {
    // Full admins see everything unconditionally
    if (isFullAdmin) return true;
    // Role-limited users see unrestricted items + items matching their roles
    return !requiredRoles || requiredRoles.some((role) => adminRoles.includes(role));
  };

  const grouped = groupBySection(
    navForBackend(commandItems, portalOrigin).filter((item) => canSeeItem(item.requiredRoles)),
  );

  function handleSelect(item: CommandItem) {
    setOpen(false);
    if (item.external) {
      window.open(item.href, "_blank", "noopener,noreferrer");
      return;
    }
    router.push(item.href);
  }

  return (
    <>
      {/* Backdrop + modal using DaisyUI modal classes */}
      <dialog
        className={`modal ${open ? "modal-open" : ""}`}
        aria-modal={open}
        aria-label="Command palette"
        onClose={() => setOpen(false)}
      >
        {/* biome-ignore lint/a11y/useKeyWithClickEvents: backdrop click to close */}
        {/* biome-ignore lint/a11y/noStaticElementInteractions: DaisyUI modal backdrop pattern */}
        <div className="modal-backdrop" onClick={() => setOpen(false)} />
        <div className="modal-box max-w-lg p-0">
          <Command label="Admin navigation" loop className="flex flex-col">
            <div className="flex items-center gap-2 border-b px-3">
              <label htmlFor="command-palette-input" className="sr-only">
                Search admin pages
              </label>
              <Search className="h-4 w-4 shrink-0 text-base-content/40" aria-hidden="true" />
              <Command.Input
                id="command-palette-input"
                ref={inputRef}
                placeholder="Search pages..."
                className="h-12 w-full border-0 bg-transparent text-sm outline-none placeholder:text-base-content/40 focus:outline-none focus:ring-0"
              />
              <kbd className="kbd kbd-sm shrink-0 text-base-content/40">esc</kbd>
            </div>

            <Command.List className="max-h-80 overflow-y-auto p-2">
              <Command.Empty className="py-6 text-center text-base-content/50 text-sm">No pages found.</Command.Empty>

              {[...grouped.entries()].map(([section, items]) => (
                <Command.Group key={section} heading={section} className="mb-1">
                  {items.map((item) => {
                    const Icon = item.icon;
                    return (
                      <Command.Item
                        key={item.href}
                        value={`${item.label} ${item.section}`}
                        keywords={item.keywords}
                        onSelect={() => handleSelect(item)}
                        className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm aria-selected:bg-base-200"
                      >
                        <Icon className="h-4 w-4 shrink-0 text-base-content/60" />
                        <span>{item.label}</span>
                        <span className="ml-auto text-base-content/40 text-xs">{item.section}</span>
                      </Command.Item>
                    );
                  })}
                </Command.Group>
              ))}
            </Command.List>
          </Command>
        </div>
      </dialog>
    </>
  );
}
