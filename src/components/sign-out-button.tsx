"use client";

import { useState } from "react";

import { LogOut } from "lucide-react";

import { createClient } from "@/lib/supabase/client";

interface SignOutButtonProps {
  redirectTo?: string;
  className?: string;
}

export function SignOutButton({ redirectTo = "/login", className }: SignOutButtonProps) {
  const [loading, setLoading] = useState(false);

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
