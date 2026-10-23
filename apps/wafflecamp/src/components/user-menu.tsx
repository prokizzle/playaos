"use client";

import { useState } from "react";

import Link from "next/link";

import { LogOut, Settings, User } from "lucide-react";

import { PlayaosSignOutForm } from "@/components/playaos-sign-out-form";
import { Avatar } from "@/components/ui/avatar";
import type { PlayaosBackend } from "@/lib/playaos/flag";
import { createClient } from "@/lib/supabase/client";

interface UserMenuProps {
  name: string;
  email: string;
  photoUrl?: string | null;
  /** Server-resolved backend. Under `playaos` sign-out ends the PlayaOS session, not the legacy one (PLA-1386). */
  backend?: PlayaosBackend;
}

export function UserMenu({ name, email, photoUrl, backend = "legacy" }: UserMenuProps) {
  const [signingOut, setSigningOut] = useState(false);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      const supabase = createClient();
      await supabase.auth.signOut();
    } catch {
      // Redirect regardless — middleware handles stale sessions
    }
    window.location.href = "/login";
  }

  return (
    <div className="dropdown dropdown-end">
      <button type="button" tabIndex={0} aria-label={name || email} className="btn btn-ghost gap-2">
        <Avatar name={name} photoUrl={photoUrl} size="sm" />
        <span className="hidden max-w-[120px] truncate sm:inline">{name}</span>
      </button>
      <ul tabIndex={-1} className="dropdown-content menu z-50 mt-2 w-56 rounded-box bg-base-100 p-2 shadow-lg">
        <li className="menu-title px-2 py-1">
          <span className="truncate font-normal text-base-content/60 text-xs">{email}</span>
        </li>
        <li>
          <Link href="/member/profile">
            <User className="h-4 w-4" />
            View Profile
          </Link>
        </li>
        <li>
          <Link href="/member/account">
            <Settings className="h-4 w-4" />
            Account Settings
          </Link>
        </li>
        <li className="p-0">
          <div className="divider my-0" />
        </li>
        <li>
          {backend === "playaos" ? (
            <PlayaosSignOutForm />
          ) : (
            <button type="button" onClick={handleSignOut} disabled={signingOut}>
              <LogOut className="h-4 w-4" />
              {signingOut ? "Signing out…" : "Sign Out"}
            </button>
          )}
        </li>
      </ul>
    </div>
  );
}
