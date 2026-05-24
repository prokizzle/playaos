"use client";

import { Link2 } from "lucide-react";

export function ConnectedAccountsSection() {
  return (
    <div className="card border border-base-300 bg-base-100">
      <div className="card-body">
        <h2 className="card-title flex items-center gap-2">
          <Link2 className="h-5 w-5" />
          Connected Accounts
        </h2>
        <p className="text-base-content/60 text-sm">
          Connected social providers are managed by Supabase Auth during sign-in.
        </p>
      </div>
    </div>
  );
}
