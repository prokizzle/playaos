"use client";

import Link from "next/link";

import { Avatar } from "@playa-os/portal-ui/ui/avatar";
import { Button } from "@playaos/ui-kit";
import { LogOut, Settings, User } from "lucide-react";

import { createBrowserSupabaseClient } from "@/lib/supabase-browser";

interface UserMenuProps {
  name: string | null;
  profilePhotoPath: string | null;
  gravatarUrl: string | null;
}

export function UserMenu({ name, profilePhotoPath, gravatarUrl }: UserMenuProps) {
  async function handleSignOut() {
    try {
      const supabase = createBrowserSupabaseClient();
      await supabase.auth.signOut();
      window.location.href = "/login";
    } catch {
      window.location.href = "/login";
    }
  }

  return (
    <div className="dropdown dropdown-end">
      <Button variant="ghost" tabIndex={0} className="gap-2 px-2">
        <Avatar name={name} photoUrl={profilePhotoPath} gravatarUrl={gravatarUrl} size="sm" />
        <span className="hidden text-sm sm:inline">{name?.split(" ")[0] ?? "Menu"}</span>
      </Button>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: DaisyUI dropdown pattern requires tabIndex on ul */}
      <ul tabIndex={0} className="menu dropdown-content z-50 w-52 rounded-box bg-base-100 p-2 shadow-lg">
        <li>
          <Link href="/member/profile">
            <User className="h-4 w-4" />
            View Profile
          </Link>
        </li>
        <li>
          <Link href="/member/settings/account">
            <Settings className="h-4 w-4" />
            Account Settings
          </Link>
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
