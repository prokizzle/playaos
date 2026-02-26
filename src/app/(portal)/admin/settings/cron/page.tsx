import Link from "next/link";
import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";

/**
 * Cron & Reminders settings — Super Admin only.
 * Reminder emails (payment, shift, document, onboarding) are handled by a third-party service; no in-app cron for these.
 */
export default async function CronSettingsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (!profile || profile.role !== "super_admin") redirect("/admin/dashboard");

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/settings" className="text-primary text-sm hover:underline">
          ← Advanced Settings
        </Link>
        <h1 className="mt-2 font-bold text-2xl">Cron & Reminders</h1>
        <p className="mt-1 text-base-content/60 text-sm">
          Scheduled reminder emails (payment, shift, document, onboarding) are sent by a third-party service. This page is
          kept for reference; no in-app toggle is used.
        </p>
      </div>
    </div>
  );
}
