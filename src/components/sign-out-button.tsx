"use client";

import { useState } from "react";

import { useClerk } from "@clerk/nextjs";
import { LogOut } from "lucide-react";

interface SignOutButtonProps {
  redirectTo?: string;
  className?: string;
}

export function SignOutButton({ redirectTo = "/login", className }: SignOutButtonProps) {
  const { signOut } = useClerk();
  const [loading, setLoading] = useState(false);

  async function handleSignOut() {
    setLoading(true);
    try {
      await signOut({ redirectUrl: redirectTo });
    } catch {
      window.location.href = redirectTo;
    }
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
