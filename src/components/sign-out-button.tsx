"use client";

import { useState } from "react";

import { Button, type ButtonVariant } from "@playaos/ui-kit";
import { LogOut } from "lucide-react";

interface SignOutButtonProps {
  redirectTo?: string;
  className?: string;
  variant?: ButtonVariant;
}

export function SignOutButton({ redirectTo = "/login", className, variant = "ghost" }: SignOutButtonProps) {
  const [loading, setLoading] = useState(false);

  async function handleSignOut() {
    setLoading(true);
    try {
      await fetch("/api/auth/sign-out", { method: "POST" });
      window.location.href = redirectTo;
    } catch {
      window.location.href = redirectTo;
    }
  }

  return (
    <Button
      variant={variant}
      className={className ?? "w-full justify-start"}
      onClick={handleSignOut}
      loading={loading}
      loadingLabel="Signing out..."
    >
      <LogOut className="mr-2 h-4 w-4" />
      Sign Out
    </Button>
  );
}
