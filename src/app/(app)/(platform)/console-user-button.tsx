"use client";

import { createBrowserSupabaseClient } from "@playa-os/portal-infra/supabase/browser";
import { Button } from "@playaos/ui-kit";
import { LogOut, User } from "lucide-react";

interface ConsoleUserButtonProps {
  name: string | null;
  email: string;
}

export function ConsoleUserButton({ name, email }: ConsoleUserButtonProps) {
  async function handleSignOut() {
    try {
      const supabase = createBrowserSupabaseClient();
      await supabase.auth.signOut();
    } catch {
      // ignore
    }
    window.location.href = "/login";
  }

  const displayName = name || email.split("@")[0];
  const initials = displayName
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="dropdown dropdown-end">
      <Button variant="ghost" tabIndex={0} className="btn-circle avatar placeholder">
        <div className="w-10 rounded-full bg-primary text-primary-content">
          <span className="text-sm">{initials}</span>
        </div>
      </Button>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: DaisyUI dropdown pattern requires tabIndex on ul */}
      <ul tabIndex={0} className="menu dropdown-content z-50 w-52 rounded-box bg-base-100 p-2 shadow-lg">
        <li className="px-3 py-2 text-base-content/60 text-sm">
          <User className="h-4 w-4" />
          {email}
        </li>
        <li className="mt-1 border-base-300 border-t pt-1" />
        <li>
          <button type="button" onClick={handleSignOut}>
            <LogOut className="h-4 w-4" />
            Sign Out
          </button>
        </li>
      </ul>
    </div>
  );
}
