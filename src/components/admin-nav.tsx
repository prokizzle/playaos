"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { getCampFeatures } from "@playa-os/portal-data/config/camp";
import {
  Archive,
  BarChart3,
  Bell,
  Bike,
  BookOpen,
  Building2,
  Calendar,
  CalendarDays,
  Car,
  CheckSquare,
  ChefHat,
  ClipboardList,
  CreditCard,
  FileText,
  GraduationCap,
  Home,
  LayoutDashboard,
  LogIn,
  Mail,
  Package,
  PiggyBank,
  Receipt,
  Settings,
  Shirt,
  Sparkles,
  Tag,
  Ticket,
  UserCog,
  Users,
  UtensilsCrossed,
} from "lucide-react";

import type { OrgFeature } from "@/lib/casl/abilities";
import { isFeatureEnabled } from "@/lib/casl/features";
import { cn } from "@/lib/utils";

type AdminRole = "finance" | "operations" | "membership" | "scholarship";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  requiredRole?: AdminRole; // If set, only show to users with this role
  requiredFeature?: OrgFeature; // If set, only show when org has this feature
}

interface NavSection {
  title?: string;
  items: NavItem[];
}

const navSections: NavSection[] = [
  {
    // Top-level (no header)
    items: [{ href: "/admin/dashboard", label: "Dashboard", icon: LayoutDashboard }],
  },
  {
    title: "Members",
    items: [
      {
        href: "/admin/applications",
        label: "Applications",
        icon: ClipboardList,
        requiredFeature: "ApplicationWorkflow",
      },
      { href: "/admin/members", label: "Members", icon: Users },
      { href: "/admin/accounts", label: "Accounts", icon: UserCog },
      { href: "/admin/member-tags", label: "Member Tags", icon: Tag },
    ],
  },
  {
    title: "Finance",
    items: [
      { href: "/admin/payments", label: "Payments", icon: CreditCard, requiredRole: "finance" },
      { href: "/admin/dues", label: "Dues", icon: Receipt, requiredRole: "finance" },
      { href: "/admin/scholarships", label: "Scholarships", icon: GraduationCap, requiredRole: "finance" },
      {
        href: "/admin/budget",
        label: "Budget",
        icon: PiggyBank,
        requiredRole: "finance",
        requiredFeature: "BudgetManagement",
      },
      {
        href: "/admin/vendors",
        label: "Vendors",
        icon: Building2,
        requiredRole: "finance",
        requiredFeature: "VendorManagement",
      },
    ],
  },
  {
    title: "Bookkeeping",
    items: [
      { href: "/admin/bookkeeping", label: "Active Year", icon: BookOpen, requiredRole: "finance" },
      { href: "/admin/bookkeeping/archive", label: "Year Archive", icon: Archive, requiredRole: "finance" },
    ],
  },
  {
    title: "Camp",
    items: [
      { href: "/admin/shelters", label: "Shelters", icon: Home, requiredFeature: "ShelterManagement" },
      { href: "/admin/inventory", label: "Inventory", icon: Package, requiredFeature: "InventoryManagement" },
      { href: "/admin/shifts", label: "Shifts", icon: Calendar },
      { href: "/admin/tasks", label: "Tasks", icon: CheckSquare, requiredFeature: "TasksManagement" },
      { href: "/admin/packing-list", label: "Packing List", icon: ClipboardList },
    ],
  },
  ...(getCampFeatures().offersMeals
    ? [
        {
          title: "Kitchen",
          items: [
            {
              href: "/admin/kitchen",
              label: "Dashboard",
              icon: ChefHat,
              requiredFeature: "KitchenManagement" as OrgFeature,
            },
            {
              href: "/admin/kitchen/menu-planning",
              label: "Menu Planning",
              icon: UtensilsCrossed,
              requiredFeature: "KitchenManagement" as OrgFeature,
            },
            {
              href: "/admin/kitchen/inventory",
              label: "Inventory",
              icon: Package,
              requiredFeature: "KitchenManagement" as OrgFeature,
            },
            {
              href: "/admin/kitchen/shifts",
              label: "Shifts",
              icon: Calendar,
              requiredFeature: "KitchenManagement" as OrgFeature,
            },
            {
              href: "/admin/kitchen/briefing",
              label: "AI Briefing",
              icon: LayoutDashboard,
              requiredFeature: "KitchenManagement" as OrgFeature,
            },
          ],
        },
      ]
    : []),
  {
    title: "Logistics",
    items: [
      { href: "/admin/tickets", label: "Tickets", icon: Ticket },
      { href: "/admin/sap", label: "Early Arrival", icon: Car },
      { href: "/admin/bikes", label: "Bike Fleet", icon: Bike, requiredFeature: "VehicleRegistration" },
      { href: "/admin/checkin", label: "Check-In", icon: LogIn, requiredFeature: "CampCheckin" },
    ],
  },
  {
    title: "Communications",
    items: [
      { href: "/admin/documents", label: "Documents", icon: FileText },
      { href: "/admin/documents/waiver-builder", label: "Waiver Builder", icon: Sparkles },
      { href: "/admin/email", label: "Email", icon: Mail },
      { href: "/admin/notifications", label: "Notifications", icon: Bell },
      { href: "/admin/contacts", label: "Contacts", icon: Users },
      { href: "/admin/drive", label: "Google Drive", icon: FileText },
    ],
  },
  {
    title: "Activities",
    items: [
      { href: "/admin/meetings", label: "Meetings", icon: Calendar },
      { href: "/admin/calendar", label: "Calendar", icon: Calendar },
    ],
  },
  {
    title: "Reports",
    items: [
      { href: "/admin/headcounts", label: "Headcounts", icon: BarChart3 },
      { href: "/admin/headcounts/tshirts", label: "T-Shirts", icon: Shirt },
      { href: "/admin/headcounts/arrivals", label: "Arrivals", icon: CalendarDays },
      { href: "/admin/headcounts/dietary", label: "Dietary", icon: UtensilsCrossed },
    ],
  },
];

interface SettingsItem {
  href: string;
  label: string;
  requiredRole?: AdminRole;
  requiredFeature?: OrgFeature; // Mirrors NavItem — wrap in <FeatureGate> when set
}

const settingsItems: SettingsItem[] = [
  { href: "/admin/settings/fees", label: "RV Fees", requiredRole: "finance" },
  { href: "/admin/settings/discounts", label: "Discount Codes", requiredRole: "finance" },
  { href: "/admin/settings/givebutter-widgets", label: "Givebutter Widgets", requiredRole: "finance" },
  { href: "/admin/settings/dates", label: "Important Dates" },
  { href: "/admin/settings/scheduling", label: "Interview Scheduling" },
  { href: "/admin/settings/integrations", label: "Integrations" },
  { href: "/admin/settings/years", label: "Camp Years" },
  { href: "/admin/settings/teams", label: "Admin Teams", requiredFeature: "AdminTeams" },
];

interface AdminNavProps {
  adminRoles: string[];
  isFullAdmin?: boolean; // true for admin/super_admin role, false for role-based access only
  planningYear?: number | null; // Year number if a planning year exists (for dynamic nav item)
  features?: Record<string, unknown> | null; // organizations.features jsonb (default-allow on absent)
}

export function AdminNav({ adminRoles, isFullAdmin = false, planningYear, features = null }: AdminNavProps) {
  const pathname = usePathname();

  // Filter items based on required roles
  // - Full admins see everything (items with no requiredRole + items matching their roles)
  // - Role-only users (e.g., finance) see ONLY items matching their specific roles
  const canSeeItem = (requiredRole?: AdminRole) => {
    if (isFullAdmin) {
      // Full admins see items with no role requirement OR items matching their roles
      return !requiredRole || adminRoles.includes(requiredRole);
    }
    // Role-only users see ONLY items that match their specific roles
    return requiredRole && adminRoles.includes(requiredRole);
  };

  // Feature filtering — read directly from organizations.features (default-allow
  // on absent flag). Deliberately NOT going through CASL FeatureGate, which
  // checks ability.can(...) — the ability is built from org_abilities and does
  // not include preset OrgFeature flags. Pre-PLA-238 the existing tags relied
  // on the same broken path; doing this filter here resolves both that latent
  // bug and the empty-Settings-header issue (sections/items are filtered
  // before render, so no header is shown when nothing passes both checks).
  const passesFeature = (requiredFeature?: OrgFeature) => {
    if (!requiredFeature) return true;
    return isFeatureEnabled(features, requiredFeature);
  };

  // Add dynamic "[Year] Setup" item to Bookkeeping section when a planning year exists
  const sectionsWithDynamicItems = navSections.map((section) => {
    if (section.title === "Bookkeeping" && planningYear && canSeeItem("finance")) {
      const setupItem: NavItem = {
        href: "/admin/bookkeeping/setup",
        label: `${planningYear} Setup`,
        icon: Settings,
        requiredRole: "finance",
      };
      return {
        ...section,
        items: [...section.items, setupItem],
      };
    }
    return section;
  });

  // Filter sections to only include those with visible items (role + feature)
  const visibleSections = sectionsWithDynamicItems
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => canSeeItem(item.requiredRole) && passesFeature(item.requiredFeature)),
    }))
    .filter((section) => section.items.length > 0);

  const visibleSettingsItems = settingsItems.filter(
    (item) => canSeeItem(item.requiredRole) && passesFeature(item.requiredFeature),
  );

  return (
    <nav className="flex flex-col">
      {visibleSections.map((section, sectionIndex) => (
        <div key={section.title ?? "top"} className={sectionIndex > 0 ? "mt-4" : ""}>
          {/* Section header */}
          {section.title && (
            <div className="mb-1 px-3 py-1 font-medium text-base-content/40 text-xs uppercase tracking-wider">
              {section.title}
            </div>
          )}

          {/* Section items — feature filter already applied to visibleSections */}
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
      ))}

      {/* Settings Section - only show if user has any visible settings items */}
      {visibleSettingsItems.length > 0 && (
        <div className="mt-4 border-t pt-4">
          <div className="flex items-center gap-3 px-3 py-2 font-medium text-base-content/60 text-sm">
            <Settings className="h-4 w-4" />
            Settings
          </div>
          {visibleSettingsItems.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex items-center gap-3 rounded-lg px-3 py-2 pl-10 text-sm transition-colors",
                pathname === item.href
                  ? "bg-primary text-primary-content"
                  : "text-base-content/60 hover:bg-base-200 hover:text-base-content",
              )}
            >
              {item.label}
            </Link>
          ))}
        </div>
      )}

      {/* External: Mintlify developer docs (docs.playaos.app) */}
      <div className="mt-4 border-t pt-4">
        <a
          href="https://docs.playaos.app"
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-3 rounded-lg px-3 py-2 text-base-content/60 text-sm transition-colors hover:bg-base-200 hover:text-base-content"
        >
          <BookOpen className="h-4 w-4" />
          Developer Docs
        </a>
      </div>
    </nav>
  );
}
