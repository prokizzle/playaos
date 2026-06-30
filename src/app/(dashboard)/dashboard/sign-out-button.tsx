"use client";

import { useState } from "react";

import { Button } from "@playaos/ui-kit";

import { createMarketplaceSupabaseClient } from "@/lib/marketplace/supabase-browser";

export function SignOutButton() {
  const [pending, setPending] = useState(false);

  async function signOut() {
    setPending(true);
    try {
      const supabase = createMarketplaceSupabaseClient();
      await supabase.auth.signOut();
    } catch {
      // Even if the SDK call fails, fall through to a full reload so the user
      // leaves the authed surface.
    }
    window.location.href = "/";
  }

  return (
    <Button variant="ghost" size="sm" onClick={signOut} loading={pending} loadingLabel="Signing out…">
      Sign out
    </Button>
  );
}
