import Link from "next/link";

import { UserProfile } from "@clerk/nextjs";

export default function ConsoleSettingsPage() {
  return (
    <div>
      <h1 className="mb-6 font-bold text-2xl">Account Settings</h1>
      <div className="overflow-x-auto">
        <UserProfile
          appearance={{
            elements: {
              rootBox: "w-full",
              card: "shadow-sm border border-base-300",
            },
          }}
        />
      </div>

      <div className="card mt-8 bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Platform Email</h2>
          <p className="mb-4 text-base-content/60 text-sm">
            Configure the email provider used for platform-level emails.
          </p>
          <Link href="/settings/integrations" className="btn btn-outline">
            Manage email provider
          </Link>
        </div>
      </div>
    </div>
  );
}
