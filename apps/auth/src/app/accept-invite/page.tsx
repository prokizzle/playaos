import { getSupabaseUser } from "@/lib/supabase/server";

import { AcceptInviteForm } from "./accept-invite-form";

export const dynamic = "force-dynamic";

// Landing after /auth/confirm establishes the invited user's session. The
// invited account has no password yet, so we require one before continuing.
// The gate is the SESSION itself, not the `?error=` param: /auth/confirm only
// redirects here with an error after a failed verifyOtp (which leaves no
// session), so a present session always means a valid invite — checking the
// error param would wrongly hide the form from a user who did confirm.
export default async function AcceptInvitePage() {
  const user = await getSupabaseUser();

  if (!user) {
    return (
      <main className="mx-auto mt-12 max-w-md px-4 text-center">
        <h1 className="font-bold text-error text-xl">Invitation link invalid</h1>
        <p className="mt-2 text-base-content/70 text-sm">
          This invitation link is expired or has already been used. Ask an admin to resend your invite.
        </p>
      </main>
    );
  }

  return <AcceptInviteForm email={user.email ?? ""} />;
}
