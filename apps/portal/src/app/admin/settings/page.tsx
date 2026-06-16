import Link from "next/link";
import { redirect } from "next/navigation";

import { requireOrgContext } from "@playa-os/portal-auth/context";
import { AlertTriangle, Calendar, Clock, Database, Gift, Key, Palette, Shield, Users } from "lucide-react";

/**
 * Advanced Settings Page - Super Admin Only
 *
 * This page provides system-level configuration options that should
 * only be accessible to super administrators.
 */
export default async function AdvancedSettingsPage() {
  const { role } = await requireOrgContext();

  // Only super_admin can access this page
  if (role !== "super_admin") {
    redirect("/admin/dashboard");
  }

  return (
    <div className="space-y-8">
      <div>
        <div className="flex items-center gap-3">
          <h1 className="font-bold text-3xl">Advanced Settings</h1>
          <span className="badge badge-secondary badge-sm">
            <Shield className="mr-1 h-3 w-3" />
            Super Admin Only
          </span>
        </div>
        <p className="mt-2 text-base-content/60">System configuration and administrative tools</p>
      </div>

      {/* Warning Banner */}
      <div className="card border border-warning/30 bg-warning/10">
        <div className="card-body flex-row items-center gap-3 py-4">
          <AlertTriangle className="h-5 w-5 text-warning" />
          <p className="text-sm text-warning">
            Changes made here affect the entire system. Please proceed with caution.
          </p>
        </div>
      </div>

      {/* Settings Sections */}
      <div className="grid gap-6 md:grid-cols-2">
        {/* Appearance */}
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title flex items-center gap-2">
              <Palette className="h-5 w-5" />
              Appearance
            </h2>
            <p className="text-base-content/60 text-sm">Light mode, dark mode, or follow your system</p>
            <p className="mb-4 text-base-content/60 text-sm">
              Choose your preferred color scheme for the admin portal.
            </p>
            <Link href="/admin/settings/theme" className="text-primary text-sm hover:underline">
              Change appearance &rarr;
            </Link>
          </div>
        </div>

        {/* User Management */}
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title flex items-center gap-2">
              <Users className="h-5 w-5" />
              Role Management
            </h2>
            <p className="text-base-content/60 text-sm">Manage user roles and permissions</p>
            <p className="mb-4 text-base-content/60 text-sm">
              Promote members to admin status or revoke admin privileges.
            </p>
            <Link href="/admin/members" className="text-primary text-sm hover:underline">
              Go to Members &rarr;
            </Link>
          </div>
        </div>

        {/* API Configuration */}
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title flex items-center gap-2">
              <Key className="h-5 w-5" />
              API & Integrations
            </h2>
            <p className="text-base-content/60 text-sm">External service configuration</p>
            <p className="mb-4 text-base-content/60 text-sm">
              Configure webhooks, API keys, and third-party integrations.
            </p>
            <span className="text-base-content/60 text-sm">Coming soon</span>
          </div>
        </div>

        {/* Cron & Reminders */}
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title flex items-center gap-2">
              <Clock className="h-5 w-5" />
              Cron & Reminders
            </h2>
            <p className="text-base-content/60 text-sm">Daily reminder emails (payment, shift, document, onboarding)</p>
            <p className="mb-4 text-base-content/60 text-sm">Turn reminder emails on or off without changing code.</p>
            <Link href="/admin/settings/cron" className="text-primary text-sm hover:underline">
              Configure Cron &rarr;
            </Link>
          </div>
        </div>

        {/* What Dues Cover */}
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title flex items-center gap-2">
              <Gift className="h-5 w-5" />
              Dues Page
            </h2>
            <p className="text-base-content/60 text-sm">What members see on the Pay Camp Dues page.</p>
            <p className="mb-4 text-base-content/60 text-sm">
              Edit the dues-cover perks and choose which sections appear.
            </p>
            <Link href="/admin/settings/dues-perks" className="text-primary text-sm hover:underline">
              Edit dues page &rarr;
            </Link>
          </div>
        </div>

        {/* Database Tools */}
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title flex items-center gap-2">
              <Database className="h-5 w-5" />
              Data Management
            </h2>
            <p className="text-base-content/60 text-sm">Database and backup tools</p>
            <p className="mb-4 text-base-content/60 text-sm">Export data, manage backups, and perform maintenance.</p>
            <span className="text-base-content/60 text-sm">Coming soon</span>
          </div>
        </div>

        {/* Security / Sign-in */}
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title flex items-center gap-2">
              <Shield className="h-5 w-5" />
              Sign-in options
            </h2>
            <p className="text-base-content/60 text-sm">Google and Apple Sign-In on the login page</p>
            <p className="mb-4 text-base-content/60 text-sm">
              Enable or disable social sign-in. Both are off by default; configure providers in Supabase first.
            </p>
            <Link href="/admin/settings/auth" className="text-primary text-sm hover:underline">
              Configure Sign-in &rarr;
            </Link>
          </div>
        </div>

        {/* Vibe Check Scheduling */}
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title flex items-center gap-2">
              <Calendar className="h-5 w-5" />
              Vibe Check Scheduling
            </h2>
            <p className="text-base-content/60 text-sm">Calendar and availability settings</p>
            <p className="mb-4 text-base-content/60 text-sm">
              Connect Google Calendar and manage vibe check availability.
            </p>
            <Link href="/admin/settings/scheduling" className="text-primary text-sm hover:underline">
              Configure Scheduling &rarr;
            </Link>
          </div>
        </div>
      </div>

      {/* Standard Settings Links */}
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Standard Settings</h2>
          <p className="text-base-content/60 text-sm">These settings are also available to regular admins</p>
          <div className="mt-4 grid gap-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6">
            <Link
              href="/admin/settings/fees"
              className="rounded-lg bg-base-200 p-3 text-sm transition-colors hover:bg-base-300"
            >
              Dues Tiers
            </Link>
            <Link
              href="/admin/settings/commitments"
              className="rounded-lg bg-base-200 p-3 text-sm transition-colors hover:bg-base-300"
            >
              Commitments
            </Link>
            <Link
              href="/admin/settings/add-ons"
              className="rounded-lg bg-base-200 p-3 text-sm transition-colors hover:bg-base-300"
            >
              Add-ons
            </Link>
            <Link
              href="/admin/settings/discounts"
              className="rounded-lg bg-base-200 p-3 text-sm transition-colors hover:bg-base-300"
            >
              Discount Codes
            </Link>
            <Link
              href="/admin/settings/dates"
              className="rounded-lg bg-base-200 p-3 text-sm transition-colors hover:bg-base-300"
            >
              Important Dates
            </Link>
            <Link
              href="/admin/settings/services"
              className="rounded-lg bg-base-200 p-3 text-sm transition-colors hover:bg-base-300"
            >
              Camp Services
            </Link>
            <Link
              href="/admin/settings/scheduling"
              className="rounded-lg bg-base-200 p-3 text-sm transition-colors hover:bg-base-300"
            >
              Vibe Check Scheduling
            </Link>
            <Link
              href="/admin/settings/branding"
              className="rounded-lg bg-base-200 p-3 text-sm transition-colors hover:bg-base-300"
            >
              Camp Branding
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
