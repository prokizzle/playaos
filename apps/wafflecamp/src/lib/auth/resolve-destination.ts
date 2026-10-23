import type { SupabaseClient } from "@supabase/supabase-js";

import {
  getRedirectPathForProfile,
  NOT_REGISTERED_PATH,
  REDIRECT_PATH_ADMIN,
  REDIRECT_PATH_DEFAULT,
  REDIRECT_PATH_MEMBER_ACTIVE,
} from "@/lib/contracts/login-redirect";
import { logError } from "@/lib/errors/logger";
import type { Database } from "@/types/database";

interface ProfileRedirectInput {
  role: string | null;
  status?: string | null;
}

interface ResolveAuthDestinationArgs {
  userId: string;
  profile: ProfileRedirectInput | null;
  /**
   * True when the user arrived via the application funnel (apply magic link, ?flow=apply).
   * The apply funnel must never be diverted — a brand-new applicant has no application row
   * yet, so diverting them would block the very flow they're starting.
   */
  isApplyFlow?: boolean;
  /**
   * Whether the not-registered divert may query the legacy `applications` table.
   * False under `PLAYAOS_BACKEND=playaos`: the divert is skipped and the user goes
   * to the default destination, the same answer as a failed lookup. Callers
   * that pass false may pass a null client.
   */
  checkLegacyApplications?: boolean;
}

/**
 * Resolve where to send a user after a *sign-in*.
 *
 * Extends getRedirectPathForProfile() with a "not registered" divert: an account that is
 * neither a member/admin nor has an application on file is sent to NOT_REGISTERED_PATH with
 * instructions, instead of being silently dropped into the application wizard (or bounced to
 * login). Members, admins, in-progress applicants, and the apply funnel are left untouched.
 */
export async function resolveAuthDestination(
  supabase: SupabaseClient<Database> | null,
  { userId, profile, isApplyFlow = false, checkLegacyApplications = true }: ResolveAuthDestinationArgs,
): Promise<string> {
  const base = getRedirectPathForProfile(profile ?? { role: null, status: null });

  // Registered portal users (admin / active|approved member) → straight to the portal.
  if (base === REDIRECT_PATH_ADMIN || base === REDIRECT_PATH_MEMBER_ACTIVE) {
    return base;
  }

  // Never divert the application funnel.
  if (isApplyFlow) {
    return base;
  }

  // Any account with a recognized (non-null) role keeps its normal destination and is NEVER signed
  // out as "not registered". Promotion to member is a manual admin step, and an applicant starts a
  // draft after verifying email — so an applicant with no application row yet (e.g. a pre-provisioned
  // account, or one that hasn't saved a draft) is still a real funnel participant. Send them to
  // /apply/status, which itself routes to /apply when there is no application. Guarding on the role's
  // presence (rather than an explicit applicant/member list) keeps this aligned with the doc contract
  // below — only a null-role / no-profile orphan can reach the divert — so a future role can't slip
  // through and get a real account bounced to the not-registered page.
  if (profile?.role) {
    return base;
  }

  // Only a genuinely unrecognized account (no profile / null role) can reach the not-registered
  // page, and only when it has no application on file.
  if (!checkLegacyApplications || !supabase) {
    return REDIRECT_PATH_DEFAULT;
  }
  const hasApplication = await userHasApplication(supabase, userId);
  return hasApplication ? REDIRECT_PATH_DEFAULT : NOT_REGISTERED_PATH;
}

/**
 * Has the user ever applied (any cycle year)?
 *
 * Deliberately NOT scoped to the current calendar year: an applicant whose row was created in a
 * prior year (e.g. applied in December, signs in after Jan 1) is still a real applicant, not a
 * stranger — scoping to getFullYear() would force them onto the not-registered page and sign them
 * out. Any row (including a draft, any year) counts. Indexed via idx_applications_user (user_id).
 * On error we assume an application exists so we never wrongly flag a real applicant as
 * unregistered; the status page self-corrects a true stranger back to /apply.
 */
async function userHasApplication(supabase: SupabaseClient<Database>, userId: string): Promise<boolean> {
  const { data, error } = await supabase.from("applications").select("id").eq("user_id", userId).limit(1).maybeSingle();

  if (error) {
    logError(error, { action: "resolveAuthDestination.applicationCheck", userId });
    return true;
  }

  return data !== null;
}
