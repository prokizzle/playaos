import Link from "next/link";
import { redirect } from "next/navigation";

import { AlertTriangle, Calendar, Clock, Database, FileText, Key, Palette, Shield, Users } from "lucide-react";

import { PageHeader } from "@/components/page-header";
import { isSuperAdmin } from "@/lib/auth/abilities";
import { requirePlayaosMember } from "@/lib/playaos/request";

/**
 * Advanced Settings Page - Super Admin Only
 *
 * This page provides system-level configuration options that should
 * only be accessible to super administrators.
 */
export default async function AdvancedSettingsPage() {
  const { member } = await requirePlayaosMember();
  const superAdmin = isSuperAdmin(member.adminRoles, member.isDeveloper) || member.role === "super_admin";
  if (!superAdmin) redirect("/admin/dashboard");

  return (
    <div className="space-y-6">
      <PageHeader
        title="Advanced Settings"
        subtitle="System configuration and administrative tools"
        actions={
          <span className="badge badge-secondary">
            <Shield className="mr-1 h-3 w-3" />
            Super Admin Only
          </span>
        }
      />
      <div role="alert" className="alert alert-warning">
        <AlertTriangle className="h-5 w-5" />
        <span className="text-sm">Changes made here affect the entire system. Please proceed with caution.</span>
      </div>
      <div className="grid gap-6 md:grid-cols-2">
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
            <p className="text-base-content/60 text-sm">
              Thursday reminder emails (payment, documents, onboarding, logistics, photos, attendance)
            </p>
            <p className="mb-4 text-base-content/60 text-sm">
              Turn individual reminder types on or off without changing code.
            </p>
            <Link href="/admin/settings/cron" className="text-primary text-sm hover:underline">
              Configure Cron &rarr;
            </Link>
          </div>
        </div>

        {/* Contract Letterhead */}
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title flex items-center gap-2">
              <FileText className="h-5 w-5" />
              Contract Letterhead
            </h2>
            <p className="text-base-content/60 text-sm">Branding for contracts and waivers</p>
            <p className="mb-4 text-base-content/60 text-sm">
              Configure camp name, legal entity, address, and footer shown on all contracts.
            </p>
            <Link href="/admin/settings/contracts" className="text-primary text-sm hover:underline">
              Configure Letterhead &rarr;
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

        {/* Security Settings */}
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title flex items-center gap-2">
              <Shield className="h-5 w-5" />
              Security Settings
            </h2>
            <p className="text-base-content/60 text-sm">Authentication and access control</p>
            <p className="mb-4 text-base-content/60 text-sm">Configure authentication methods and security policies.</p>
            <span className="text-base-content/60 text-sm">Coming soon</span>
          </div>
        </div>

        {/* Interview Scheduling */}
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title flex items-center gap-2">
              <Calendar className="h-5 w-5" />
              Interview Scheduling
            </h2>
            <p className="text-base-content/60 text-sm">Calendar and availability settings</p>
            <p className="mb-4 text-base-content/60 text-sm">
              Connect Google Calendar and manage interview availability.
            </p>
            <Link href="/admin/settings/scheduling" className="text-primary text-sm hover:underline">
              Configure Scheduling &rarr;
            </Link>
          </div>
        </div>
      </div>
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Standard Settings</h2>
          <p className="text-base-content/60 text-sm">These settings are also available to regular admins</p>
          <div className="mt-4 grid gap-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6">
            <Link href="/admin/settings/fees" className="rounded-md border p-3 text-sm hover:bg-base-200">
              RV Fees
            </Link>
            <Link href="/admin/settings/dates" className="rounded-md border p-3 text-sm hover:bg-base-200">
              Important Dates
            </Link>
            <Link href="/admin/settings/scheduling" className="rounded-md border p-3 text-sm hover:bg-base-200">
              Interview Scheduling
            </Link>
            <Link
              href="/admin/settings/theme"
              className="flex items-center gap-2 rounded-md border p-3 text-sm hover:bg-base-200"
            >
              <Palette className="h-4 w-4" />
              Theme
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
