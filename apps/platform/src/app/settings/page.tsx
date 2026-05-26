// TODO: Fetch platform-level settings from API
// TODO: User account settings (email, password change via Supabase Auth)
// TODO: Platform admin settings (if user is platform admin)

import { Card, PageHeader } from "@playaos/ui-kit";

export default function PlatformSettingsPage() {
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Platform Settings" className="mb-6" />

      <div className="space-y-6">
        {/* Account */}
        <Card title="Account" className="shadow-sm">
          {/* TODO: Email, name, password change via Supabase Auth */}
          <p className="text-base-content/60">Manage your account email, name, and password.</p>
        </Card>

        {/* Sessions */}
        <Card title="Sessions" className="shadow-sm">
          {/* TODO: Active sessions list, sign out all */}
          <p className="text-base-content/60">View and manage your active sessions.</p>
        </Card>

        {/* Danger zone */}
        <Card variant="danger" title="Danger Zone">
          {/* TODO: Delete account */}
          <p className="text-base-content/60">Permanently delete your account and all associated data.</p>
        </Card>
      </div>
    </div>
  );
}
