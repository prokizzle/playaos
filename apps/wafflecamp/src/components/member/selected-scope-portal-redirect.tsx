import type { ReactNode } from "react";

import { redirect } from "next/navigation";

import { ForgetEventSelectionThenOpen } from "@/components/member/remember-event-selection";
import { ScopeReloadNotice } from "@/components/member/shell-scope";
import { getPlayaosPortalUrl } from "@/lib/playaos/env";
import { loadInSelectedScope, portalPathForScope } from "@/lib/playaos/member-page-scope";
import { forgetEventSelection } from "@/lib/playaos/remember-event-selection";
import { requirePlayaosMember } from "@/lib/playaos/request";

/**
 * Redirects a member page that only links out to the PlayaOS portal, in the scope the member shell
 * renders (#2509 review, r4561183856). The selection goes through `loadInSelectedScope`, with the
 * shell's own bootstrap read, and the link is built from the scope it returns:
 * - a valid selection, or none: redirect, the event alone in the link, or the bare path as on main;
 * - a remembered pair the API refused: the default scope's bare path, after the cookie is cleared;
 * - a year with several events: the reload notice, no redirect (the shell shows the picker);
 * - an invalid or hidden linked event: 404, from the loader.
 */
export async function redirectToPortalInSelectedScope(portalPath: string): Promise<ReactNode> {
  const { domains } = await requirePlayaosMember();
  const loaded = await loadInSelectedScope(domains, (scope) => domains.memberPortal.getOnboarding(scope));
  if (loaded.kind === "pick") return <ScopeReloadNotice />;
  const url = getPlayaosPortalUrl(portalPathForScope(portalPath, loaded.scope));
  if (loaded.forget) {
    return <ForgetEventSelectionThenOpen value={loaded.forget} href={url} actions={{ forgetEventSelection }} />;
  }
  redirect(url);
}
