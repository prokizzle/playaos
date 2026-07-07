import type { DbSchema } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { invalidate } from "@playa-os/portal-infra/cache";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { createServiceClient } from "@playa-os/portal-infra/supabase/server";
import { and, eq, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

function escapeHtml(str: string): string {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export interface EnqueueInviteEmailParams {
  orgId: string;
  profileId: string;
  email: string;
  name: string | null;
  /**
   * The camp's canonical origin (`https://{slug}.{BASE_DOMAIN}`), captured at the
   * call site — the email is delivered from a queue/webhook with no request host,
   * so the sign-in link must not be derived from build-time `getAppUrl()` (PLA-825).
   */
  origin: string;
  /** Defaults to true. Pass false on resend so the original invite timestamp is preserved. */
  updateInvitedAt?: boolean;
  /**
   * Categorizes the email in the delivery dashboard. Defaults to
   * `"member_invite"` for single-member admin and webhook invites; pass
   * `"bulk_import_welcome"` explicitly for bulk-import flows.
   */
  emailType?: string;
}

/**
 * Generate a Supabase magic link (falling back to a plain sign-in link when the member has
 * no auth user yet), enqueue a welcome email on `playaos_email_queue` for the edge function
 * to deliver, and — unless `updateInvitedAt` is false — stamp `profiles.invited_at`.
 *
 * `db` is injected so this works both from the admin "invite member" server actions and from
 * the Givebutter `ticket.created` webhook (PLA-530), which has no user session and passes the
 * privileged `dbAdmin` client. A db client cannot cross a "use server" boundary, so this lives
 * in a plain module rather than alongside the server actions.
 */
export async function enqueueInviteEmail(
  db: PostgresJsDatabase<DbSchema>,
  params: EnqueueInviteEmailParams,
): Promise<void> {
  const { orgId, profileId, email, name, origin, updateInvitedAt } = params;

  // Generate a Supabase magic link for passwordless first-time sign-in
  let magicLink: string | null = null;
  try {
    const supabase = createServiceClient();
    const { data, error: linkError } = await supabase.auth.admin.generateLink({
      type: "magiclink",
      email,
      options: { redirectTo: origin },
    });
    if (linkError) throw linkError;
    magicLink = data.properties?.action_link ?? null;
  } catch (linkError) {
    logError(linkError, { action: "enqueueInviteEmail.generateMagicLink" });
  }

  try {
    // Enqueue welcome email via pgmq for the edge function to process
    const escapedName = escapeHtml(name ?? email.split("@")[0] ?? "there");
    const signInLink = magicLink ?? `${origin}/login`;
    const escapedLink = escapeHtml(signInLink);
    await db.execute(
      sql`SELECT pgmq.send('playaos_email_queue', ${JSON.stringify({
        type: "email",
        to: email,
        from: "noreply@playaos.app",
        subject: "Welcome to PlayaOS!",
        emailType: params.emailType ?? "member_invite",
        memberId: profileId,
        orgId,
        retryCount: 0,
        html:
          `<p>Hi ${escapedName},</p>` +
          `<p>Welcome to PlayaOS! Your camp admin has invited you to join the portal.</p>` +
          (magicLink
            ? `<p><a href="${escapedLink}">Click here to sign in</a> — this magic link will sign you in automatically, no password needed.</p>`
            : `<p><a href="${escapedLink}">Sign in here</a> to access the portal.</p>`) +
          `<p>If the button doesn't work, copy and paste this URL: ${escapedLink}</p>`,
      })}::jsonb)`,
    );

    // Mark as invited only after enqueue succeeds (skip on resend)
    if (updateInvitedAt !== false) {
      await db
        .update(profiles)
        .set({ invitedAt: new Date().toISOString() })
        .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));
    }
  } catch (queueError) {
    logError(queueError, { action: "enqueueInviteEmail.enqueueEmail" });
    throw new Error("Failed to send invite email");
  } finally {
    invalidate.adminProfiles();
  }
}
