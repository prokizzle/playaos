// TODO: Fetch platform-level settings from API
// TODO: User account settings (email, password change via Supabase Auth)
// TODO: Platform admin settings (if user is platform admin)

export default function PlatformSettingsPage() {
  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="mb-6 font-bold text-2xl">Platform Settings</h1>

      <div className="space-y-6">
        {/* Account */}
        <div className="card bg-base-100 shadow-sm">
          <div className="card-body">
            <h2 className="card-title">Account</h2>
            {/* TODO: Email, name, password change via Supabase Auth */}
            <p className="text-base-content/60">Manage your account email, name, and password.</p>
          </div>
        </div>

        {/* Sessions */}
        <div className="card bg-base-100 shadow-sm">
          <div className="card-body">
            <h2 className="card-title">Sessions</h2>
            {/* TODO: Active sessions list, sign out all */}
            <p className="text-base-content/60">View and manage your active sessions.</p>
          </div>
        </div>

        {/* Danger zone */}
        <div className="card border border-error bg-base-100 shadow-sm">
          <div className="card-body">
            <h2 className="card-title text-error">Danger Zone</h2>
            {/* TODO: Delete account */}
            <p className="text-base-content/60">Permanently delete your account and all associated data.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
