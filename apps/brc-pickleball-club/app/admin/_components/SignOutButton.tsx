// app/admin/_components/SignOutButton.tsx
"use client";

import { useState } from "react";
import { Button } from "@playaos/ui";

export function SignOutButton() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signOut() {
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/session", { method: "DELETE" });
      if (!res.ok) {
        throw new Error(`sign-out failed: ${res.status}`);
      }
      window.location.href = "/";
    } catch (err) {
      console.error(err);
      setError("Sign-out failed. Please try again.");
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={pending}
        className="text-sm underline hover:no-underline"
        onClick={signOut}
      >
        {pending ? "Signing out…" : "Sign out"}
      </Button>
      {error ? (
        <span role="alert" className="text-xs text-red-600">
          {error}
        </span>
      ) : null}
    </div>
  );
}
