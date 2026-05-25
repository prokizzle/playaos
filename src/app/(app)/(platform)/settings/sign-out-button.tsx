"use client";

import { useState } from "react";

import { createBrowserSupabaseClient } from "@playa-os/portal-infra/supabase/browser";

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
    <button type="button" className="btn btn-outline btn-error" onClick={handleSignOut} disabled={loading}>
      {loading ? "Signing out..." : "Sign Out"}
    </button>
  );
}
