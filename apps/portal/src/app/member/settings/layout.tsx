import type { ReactNode } from "react";

import { PageHeader } from "@playaos/ui-kit";

import { MemberSettingsNav } from "./member-settings-nav";

/**
 * Member settings two-pane layout — the same navigation shape as the admin settings
 * surface, so "settings" teaches one mental model across the app (impeccable critique P2).
 */
export default function MemberSettingsLayout({ children }: { children: ReactNode }) {
  return (
    <div className="container max-w-5xl py-8">
      <PageHeader title="Settings" subtitle="Manage your account and preferences" className="mb-6" />
      <div className="flex min-h-0 gap-8">
        <aside className="w-52 shrink-0">
          <MemberSettingsNav />
        </aside>
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
