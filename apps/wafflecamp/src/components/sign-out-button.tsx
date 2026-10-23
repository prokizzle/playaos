"use client";

import { useState } from "react";

import { LogOut } from "lucide-react";

import { PlayaosSignOutForm } from "@/components/playaos-sign-out-form";
import type { PlayaosBackend } from "@/lib/playaos/flag";
import { createClient } from "@/lib/supabase/client";

interface SignOutButtonProps {
  /** Legacy only; the PlayaOS logout route always redirects to `/`. */
  redirectTo?: string;
  className?: string;
  /** Server-resolved backend. Under `playaos` sign-out ends the PlayaOS session (PLA-1386). */
  backend?: PlayaosBackend;
}

export function SignOutButton({ redirectTo = "/login", className, backend = "legacy" }: SignOutButtonProps) {
  const [loading, setLoading] = useState(false);

  if (backend === "playaos") {
    return (
      <PlayaosSignOutForm className={className ?? "btn btn-ghost w-full justify-start"} pendingLabel="Signing out..." />
    );
  }

  async function handleSignOut() {
    setLoading(true);
    try {
      const supabase = createClient();
      await supabase.auth.signOut();
    } catch {
      // Redirect regardless — middleware handles stale sessions
    }
    window.location.href = redirectTo;
  }

  return (
    <button
      type="button"
      className={className ?? "btn btn-ghost w-full justify-start"}
      onClick={handleSignOut}
      disabled={loading}
    >
      <LogOut className="mr-2 h-4 w-4" />
      {loading ? "Signing out..." : "Sign Out"}
    </button>
  );
}
