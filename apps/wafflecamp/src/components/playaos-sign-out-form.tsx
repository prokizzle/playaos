"use client";

import { useState } from "react";

import { LogOut } from "lucide-react";

/** Clears the sealed PlayaOS session, ends it upstream (best effort) and redirects to `/` (ADR-102). */
export const PLAYAOS_LOGOUT_PATH = "/auth/playaos/logout";

interface PlayaosSignOutFormProps {
  /** Applied to the form, which is the visible control (e.g. a DaisyUI menu item). */
  className?: string;
  label?: string;
  pendingLabel?: string;
}

/**
 * Sign-out under `PLAYAOS_BACKEND=playaos` (PLA-1386). A plain form POST, so it
 * works before hydration and the browser follows the route's 303 to `/`.
 */
export function PlayaosSignOutForm({
  className,
  label = "Sign Out",
  pendingLabel = "Signing out…",
}: PlayaosSignOutFormProps) {
  const [pending, setPending] = useState(false);

  return (
    <form method="post" action={PLAYAOS_LOGOUT_PATH} className={className} onSubmit={() => setPending(true)}>
      <button type="submit" disabled={pending} className="flex w-full cursor-pointer items-center gap-2 text-left">
        <LogOut className="h-4 w-4" />
        {pending ? pendingLabel : label}
      </button>
    </form>
  );
}
