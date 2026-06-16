import type { SidebarNavSection } from "@playaos/ui-kit";
import {
  Archive,
  BarChart3,
  Bell,
  Bike,
  BookOpen,
  Calendar,
  CalendarDays,
  Car,
  CheckSquare,
  ClipboardCheck,
  ClipboardList,
  CreditCard,
  FileText,
  GraduationCap,
  HardDrive,
  Home,
  LayoutDashboard,
  Mail,
  Package,
  Receipt,
  Settings,
  Shirt,
  Tag,
  Ticket,
  Truck,
  UserCog,
  Users,
  UtensilsCrossed,
} from "lucide-react";

/**
 * Portal admin sidebar sections.
 *
 * Only routes that actually exist under `apps/portal/src/app/admin/*` are
 * listed. Sensitive items carry `requiredRoles` (the `profile.adminRoles`
 * sub-role names: finance / operations / membership / scholarship). The
 * `SidebarNav` built-in policy shows a gated item when the user holds one of
 * its roles or is a full admin (super_admin / admin / isDeveloper → isSuperuser);
 * ungated items are always visible. See `admin-nav.tsx` for the wiring.
 */
export const adminNavSections: SidebarNavSection[] = [
  {
    // Top-level (no title) — flat group, exact match so sub-routes don't keep it lit.
    items: [{ href: "/admin/dashboard", label: "Dashboard", icon: LayoutDashboard, exact: true }],
  },
  {
    title: "Members",
    items: [
      { href: "/admin/applications", label: "Applications", icon: ClipboardList, requiredRoles: ["membership"] },
      { href: "/admin/members", label: "Members", icon: Users, requiredRoles: ["membership"] },
      { href: "/admin/accounts", label: "Accounts", icon: UserCog, requiredRoles: ["membership"] },
      { href: "/admin/member-tags", label: "Member Tags", icon: Tag, requiredRoles: ["membership"] },
    ],
  },
  {
    title: "Finance",
    items: [
      { href: "/admin/payments", label: "Payments", icon: CreditCard, requiredRoles: ["finance"] },
      { href: "/admin/dues", label: "Dues", icon: Receipt, requiredRoles: ["finance"] },
      {
        href: "/admin/scholarships",
        label: "Scholarships",
        icon: GraduationCap,
        requiredRoles: ["finance", "scholarship"],
      },
      { href: "/admin/budget", label: "Budget", icon: BarChart3, requiredRoles: ["finance"] },
    ],
  },
  {
    title: "Camp",
    items: [
      { href: "/admin/shelters", label: "Shelters", icon: Home, requiredRoles: ["operations"] },
      { href: "/admin/shifts", label: "Shifts", icon: Calendar, requiredRoles: ["operations"] },
      { href: "/admin/packing-list", label: "Packing List", icon: ClipboardList, requiredRoles: ["operations"] },
      { href: "/admin/kitchen", label: "Kitchen", icon: UtensilsCrossed, requiredRoles: ["operations"] },
      { href: "/admin/inventory", label: "Inventory", icon: Package, requiredRoles: ["operations"] },
    ],
  },
  {
    title: "Logistics",
    items: [
      { href: "/admin/tickets", label: "Tickets", icon: Ticket, requiredRoles: ["operations"] },
      { href: "/admin/vehicle-passes", label: "Vehicle Passes", icon: Car, requiredRoles: ["operations"] },
      { href: "/admin/sap", label: "Early Arrival", icon: Car, requiredRoles: ["operations"] },
      { href: "/admin/bikes", label: "Bike Fleet", icon: Bike, requiredRoles: ["operations"] },
      { href: "/admin/logistics", label: "Logistics", icon: Truck, requiredRoles: ["operations"] },
      { href: "/admin/vendors", label: "Vendors", icon: Truck, requiredRoles: ["operations"] },
    ],
  },
  {
    title: "Communications",
    items: [
      { href: "/admin/documents", label: "Documents", icon: FileText },
      { href: "/admin/email", label: "Email", icon: Mail },
      { href: "/admin/notifications", label: "Notifications", icon: Bell },
      { href: "/admin/contacts", label: "Contacts", icon: Users },
    ],
  },
  {
    title: "Activities",
    items: [
      { href: "/admin/meetings", label: "Meetings", icon: Calendar },
      { href: "/admin/calendar", label: "Calendar", icon: Calendar },
      { href: "/admin/checkin", label: "Check-In", icon: CheckSquare, requiredRoles: ["operations"] },
      { href: "/admin/tasks", label: "Tasks", icon: CheckSquare },
    ],
  },
  {
    title: "Reports",
    items: [
      // exact: parent shares a prefix with sibling children (e.g. /admin/reports/readiness)
      { href: "/admin/reports", label: "Reports", icon: BarChart3, exact: true },
      { href: "/admin/reports/readiness", label: "Readiness", icon: ClipboardCheck },
      { href: "/admin/headcounts", label: "Headcounts", icon: BarChart3, exact: true },
      { href: "/admin/headcounts/tshirts", label: "T-Shirts", icon: Shirt },
      { href: "/admin/headcounts/arrivals", label: "Arrivals", icon: CalendarDays },
      { href: "/admin/headcounts/dietary", label: "Dietary", icon: UtensilsCrossed },
    ],
  },
  {
    title: "Bookkeeping",
    items: [
      // exact: parent shares a prefix with /admin/bookkeeping/archive
      { href: "/admin/bookkeeping", label: "Bookkeeping", icon: BookOpen, requiredRoles: ["finance"], exact: true },
      { href: "/admin/bookkeeping/archive", label: "Year Archive", icon: Archive, requiredRoles: ["finance"] },
      { href: "/admin/export", label: "Exports", icon: HardDrive, requiredRoles: ["finance"] },
    ],
  },
  {
    // Settings — separated from the rest by a top border.
    separated: true,
    title: "Settings",
    titleIcon: Settings,
    items: [
      { href: "/admin/settings/member-features", label: "Member Features" },
      { href: "/admin/settings/fees", label: "RV Fees", requiredRoles: ["finance"] },
      { href: "/admin/settings/givebutter-widgets", label: "Givebutter Widgets", requiredRoles: ["finance"] },
      { href: "/admin/settings/discounts", label: "Discounts", requiredRoles: ["finance"] },
      { href: "/admin/settings/dates", label: "Important Dates" },
      { href: "/admin/settings/scheduling", label: "Vibe Check Scheduling", requiredRoles: ["membership"] },
      { href: "/admin/settings/integrations", label: "Integrations" },
      { href: "/admin/settings/branding", label: "Branding" },
      { href: "/admin/settings/theme", label: "Theme" },
      { href: "/admin/settings/teams", label: "Teams" },
      { href: "/admin/settings/years", label: "Camp Years" },
    ],
  },
];
