import Link from "next/link";

import { Bell, KeyRound, Palette, User } from "lucide-react";

export default function MemberSettingsPage() {
  return (
    <div className="container max-w-4xl py-8">
      <div className="mb-8">
        <h1 className="font-bold text-3xl">Settings</h1>
        <p className="mt-2 text-base-content/60">Manage your account and preferences</p>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        {/* Profile Settings */}
        <Link href="/member/profile">
          <div className="card h-full bg-base-100 shadow transition-colors hover:border-primary/50">
            <div className="card-body">
              <h2 className="card-title flex items-center gap-2">
                <User className="h-5 w-5" />
                Profile
              </h2>
              <p className="text-base-content/60">Update your personal information and photo</p>
              <p className="text-base-content/60 text-sm">
                Edit your name, contact details, emergency contacts, and dietary preferences.
              </p>
            </div>
          </div>
        </Link>

        {/* Theme Settings */}
        <Link href="/member/settings/theme">
          <div className="card h-full bg-base-100 shadow transition-colors hover:border-primary/50">
            <div className="card-body">
              <h2 className="card-title flex items-center gap-2">
                <Palette className="h-5 w-5" />
                Theme
              </h2>
              <p className="text-base-content/60">Customize your dashboard appearance</p>
              <p className="text-base-content/60 text-sm">
                Choose from over 30 color themes including light and dark options.
              </p>
            </div>
          </div>
        </Link>

        {/* Account Settings */}
        <Link href="/member/account">
          <div className="card h-full bg-base-100 shadow transition-colors hover:border-primary/50">
            <div className="card-body">
              <h2 className="card-title flex items-center gap-2">
                <KeyRound className="h-5 w-5" />
                Account
              </h2>
              <p className="text-base-content/60">Password, email, and connected accounts</p>
              <p className="text-base-content/60 text-sm">
                Change your password, update your email address, or manage connected social logins.
              </p>
            </div>
          </div>
        </Link>

        {/* Preferences */}
        <Link href="/member/settings/preferences">
          <div className="card h-full bg-base-100 shadow transition-colors hover:border-primary/50">
            <div className="card-body">
              <h2 className="card-title flex items-center gap-2">
                <Bell className="h-5 w-5" />
                Preferences
              </h2>
              <p className="text-base-content/60">Notification and communication preferences</p>
              <p className="text-base-content/60 text-sm">Manage email notifications and communication settings.</p>
            </div>
          </div>
        </Link>
      </div>
    </div>
  );
}
