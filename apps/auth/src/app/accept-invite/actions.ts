"use server";

import { db, profiles } from "@playa-os/db";
import * as Sentry from "@sentry/nextjs";
import { and, eq, inArray } from "drizzle-orm";

import { getSupabaseUser } from "@/lib/supabase/server";

import { type NeutralLoginRedirectResult, resolveNeutralLoginRedirect } from "../login/actions";

// Called after the invited admin sets their password. Activates the ADMIN
// invite profiles this Supabase user holds (invite_sent -> active) and resolves
// where to send them next (platform / their one camp / camp picker).
//
// Scoped to admin/super_admin roles on purpose: invite_sent is also used by
// member/applicant workflows, so a blanket flip would wrongly activate
// unrelated pending member/applicant profiles for the same user.
//
// Cross-org note: the update is not scoped by orgId because this page carries no
// org context (the invite link is org-agnostic). This does NOT change authorization
// — portal/platform auth resolves a profile by (orgId, supabaseUserId) with no
// status filter, so an invite_sent admin profile already grants access in its org;
// the flip only normalizes status/cap bookkeeping. If a user holds pending admin
// invites in multiple orgs, setting a password activates all of them. Per-org-scoped
// activation would require threading orgId through the invite link (email template +
// redirect) and is a tracked follow-up.
//
// NOTE: admin/member cap enforcement at activation is a separate tracked
// follow-up (see apps/platform/src/app/orgs/[orgId]/admins/actions.ts) —
// inviting N+1 admins and accepting could exceed the cap until that gate
// lands here.
export async function completeInviteAcceptance(): Promise<NeutralLoginRedirectResult> {
  const user = await getSupabaseUser();
  if (!user) return { ok: false, error: "not_signed_in" };

  // Activation is best-effort (cosmetic + cap accounting) and must not block a
  // user who just set their password — a DB failure is logged, not surfaced, and
  // we still resolve the post-login redirect. Otherwise an unhandled exception
  // here would bubble past the client form into a generic error page.
  try {
    await db
      .update(profiles)
      .set({ status: "active" })
      .where(
        and(
          eq(profiles.supabaseUserId, user.id),
          eq(profiles.status, "invite_sent"),
          inArray(profiles.role, ["admin", "super_admin"]),
        ),
      );
  } catch (err) {
    Sentry.captureException(err, { tags: { area: "auth", flow: "accept-invite" } });
  }

  return resolveNeutralLoginRedirect();
}
