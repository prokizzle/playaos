import Link from "next/link";

import { Bell, Palette, Shield, User } from "lucide-react";

export default function MemberSettingsPage() {
  return (
    <div className="container max-w-4xl py-8">
      <div className="mb-8">
        <h1 className="font-bold text-3xl">Settings</h1>
        <p className="mt-2 text-base-content/60">Manage your account and preferences</p>
      </div>

      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        {/* Profile Settings */}
        <Link href="/member/profile">
          <div className="card h-full border border-base-300 bg-base-100 shadow-sm transition-colors hover:border-primary/50">
            <div className="card-body">
              <h2 className="card-title flex items-center gap-2">
                <User className="h-5 w-5" />
                Profile
              </h2>
              <p className="text-base-content/60">Update your personal information and photo</p>
            </div>
          </div>
        </Link>

        {/* Appearance */}
        <Link href="/member/settings/theme">
          <div className="card h-full border border-base-300 bg-base-100 shadow-sm transition-colors hover:border-primary/50">
            <div className="card-body">
              <h2 className="card-title flex items-center gap-2">
                <Palette className="h-5 w-5" />
                Appearance
              </h2>
              <p className="text-base-content/60">Light mode, dark mode, or follow your system</p>
            </div>
          </div>
        </Link>

        {/* Account & Security */}
        <Link href="/member/settings/account">
          <div className="card h-full border border-base-300 bg-base-100 shadow-sm transition-colors hover:border-primary/50">
            <div className="card-body">
              <h2 className="card-title flex items-center gap-2">
                <Shield className="h-5 w-5" />
                Account & Security
              </h2>
              <p className="text-base-content/60">Password, email, and connected accounts</p>
            </div>
          </div>
        </Link>

        {/* Preferences */}
        <Link href="/member/settings/preferences">
          <div className="card h-full border border-base-300 bg-base-100 shadow-sm transition-colors hover:border-primary/50">
            <div className="card-body">
              <h2 className="card-title flex items-center gap-2">
                <Bell className="h-5 w-5" />
                Preferences
              </h2>
              <p className="text-base-content/60">Notification and communication settings</p>
            </div>
          </div>
        </Link>
      </div>
    </div>
  );
}
