"use client";

import { useState } from "react";

import { createBrowserSupabaseClient } from "@playa-os/portal-infra/supabase/browser";
import { Button } from "@playaos/ui-kit";

export function SignOutButton() {
  const [loading, setLoading] = useState(false);

  async function handleSignOut() {
    setLoading(true);
    try {
      const supabase = createBrowserSupabaseClient();
      await supabase.auth.signOut();
    } catch {
      // ignore
    }
    window.location.href = "/login";
  }

  return (
    <Button
      variant="outline"
      className="btn-error"
      onClick={handleSignOut}
      loading={loading}
      loadingLabel="Signing out..."
    >
      Sign Out
    </Button>
  );
}
