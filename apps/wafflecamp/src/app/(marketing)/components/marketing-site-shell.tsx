import type { ReactNode } from "react";

import { draftMode } from "next/headers";
import { connection } from "next/server";

import { VisualEditing } from "next-sanity/visual-editing";

import { isSuperAdmin as checkSuperAdmin, getAdminRolesFromProfile } from "@/lib/auth/abilities";
import { getCurrentMember } from "@/lib/playaos";
import { globalBackend } from "@/lib/playaos/flag";
import { SanityLive, sanityFetch } from "@/lib/sanity/live";
import { SITE_SETTINGS_QUERY } from "@/lib/sanity/queries";
import type { SiteSettings } from "@/lib/sanity/types";
import { createClient } from "@/lib/supabase/server";

import { MarketingFooter } from "./marketing-footer";
import { MarketingNav } from "./marketing-nav";

interface MarketingSiteShellProps {
  children: ReactNode;
}

/**
 * Shared marketing chrome: nav, footer, Sanity live, visual editing (admins + draft).
 * Used by `(marketing)/layout` and by `MarketingHomePage` on `/` (outside that layout).
 */
export async function MarketingSiteShell({ children }: MarketingSiteShellProps) {
  await connection();
  const [{ data: settings }, isDraftMode, session] = await Promise.all([
    sanityFetch({ query: SITE_SETTINGS_QUERY }),
    draftMode().then((d) => d.isEnabled),
    (async () => {
      if (globalBackend() === "playaos") {
        const member = await getCurrentMember();
        return {
          isLoggedIn: member !== null,
          profile: member
            ? { role: member.role, admin_roles: member.adminRoles, is_developer: member.isDeveloper }
            : null,
        };
      }
      const supabase = await createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return { isLoggedIn: false, profile: null };
      const { data } = await supabase
        .from("profiles")
        .select("role, admin_roles, is_developer")
        .eq("id", user.id)
        .maybeSingle();
      return { isLoggedIn: true, profile: data };
    })(),
  ]);
  const { isLoggedIn, profile } = session;

  const adminRoles = getAdminRolesFromProfile(profile);
  const isDeveloper = profile?.is_developer === true;
  const canUseSanityVisualEditing =
    isDraftMode || (isLoggedIn && (profile?.role === "admin" || checkSuperAdmin(adminRoles, isDeveloper)));

  return (
    <div data-theme="waffles-marketing" className="flex min-h-screen flex-col bg-base-100 text-base-content">
      <MarketingNav settings={settings as SiteSettings | null} isLoggedIn={isLoggedIn} />
      <main className="flex-1">{children}</main>
      <MarketingFooter settings={settings as SiteSettings | null} isLoggedIn={isLoggedIn} />
      <SanityLive />
      {canUseSanityVisualEditing && <VisualEditing />}
    </div>
  );
}
