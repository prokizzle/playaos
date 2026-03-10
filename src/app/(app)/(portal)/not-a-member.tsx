"use client";

import { useState } from "react";

import { useClerk } from "@clerk/nextjs";

export function NotAMember() {
  const { signOut } = useClerk();
  const [loading, setLoading] = useState(false);

  async function handleSignOut() {
    setLoading(true);
    try {
      await signOut({ redirectUrl: "/login" });
    } catch {
      window.location.href = "/login";
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-base-200">
      <div className="card w-full max-w-md bg-base-100 shadow-xl">
        <div className="card-body text-center">
          <h1 className="font-bold text-2xl">Not a member</h1>
          <p className="text-base-content/60">
            Your account is not associated with this camp. If you believe this is a mistake, contact the camp
            administrator.
          </p>
          <div className="card-actions mt-4 justify-center">
            <button type="button" className="btn btn-outline" onClick={handleSignOut} disabled={loading}>
              {loading ? "Signing out..." : "Sign in with a different account"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
