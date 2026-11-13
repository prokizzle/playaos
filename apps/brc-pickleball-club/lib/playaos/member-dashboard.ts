import "server-only";
import { ApiClientError, ApiErrorCode, type MemberBootstrap, type MemberGateId } from "@playaos/api-client";
import type { DashboardChecklistItem } from "@playaos/ui";
import { readMemberCampYear, type BrcMemberContext } from "./member-context";
import { readMemberDues } from "./member-dues";
import type { MemberShellScope } from "./event-selection";

const GATES: Record<MemberGateId, { label: string; href?: string }> = {
  attendance: { label: "Confirm attendance", href: "/member/onboarding" },
  account: { label: "Review your account", href: "/member/onboarding" },
  documents: { label: "Review camp documents", href: "/member/onboarding" },
  profile: { label: "Complete your profile", href: "/member/onboarding" },
  shelter: { label: "Confirm shelter arrangements", href: "/member/onboarding" },
};
/**
 * The home's preparation checklist. An event's gates link to that event's onboarding (#2510 review):
 * a bare /member/onboarding resolves from the cookie, which another tab, or a link not yet
 * remembered, may point at another event.
 */
export function projectDashboardGates(bootstrap: MemberBootstrap) {
  const scoped = (href: string | undefined) =>
    href && bootstrap.eventId
      ? `${href}?${new URLSearchParams({ eventId: bootstrap.eventId, year: String(bootstrap.year) })}`
      : href;
  const items: DashboardChecklistItem[] = bootstrap.gates.steps
    .filter((step) => step.status !== "not_applicable")
    .map((step) => ({
      id: step.id,
      label: GATES[step.id].label,
      status: step.status === "complete" ? "complete" : "pending",
      href: scoped(GATES[step.id].href),
      actionLabel: "Review",
    }));
  const gate = bootstrap.gates.nextGate ? GATES[bootstrap.gates.nextGate] : null;
  const next = gate ? { ...gate, href: scoped(gate.href) } : null;
  return { items, next };
}
/**
 * An error the member shell answers with the event picker or a 404 (member-shell-scope.ts), so it
 * must reach the page instead of reading as an unavailable widget: 409 EVENT_REQUIRED, or 404 for a
 * selected event.
 */
function isEventScopeError(error: unknown, scope: MemberShellScope): boolean {
  if (!(error instanceof ApiClientError)) return false;
  return (error.status === 409 && error.code === ApiErrorCode.EVENT_REQUIRED) || (error.status === 404 && !!scope);
}

/**
 * The member home for the shell's selected event (playa-0i3qp.11.109), else the configured camp
 * year. An event answers for its own year, so only unscoped reads are held to the configured one.
 * Dues stay on the configured year.
 */
export async function readMemberHome(ctx: BrcMemberContext, scope?: MemberShellScope) {
  // A selected event answers for itself, so its reads proceed without a configured camp year (dues
  // then stay unavailable) and a missing event still reaches the API for its 404 or the picker.
  let year: number | null = null;
  try {
    year = await readMemberCampYear(ctx);
  } catch {
    if (!scope) return { dashboard: null, bootstrap: null, dues: null, year: null };
  }
  const unavailable = (error: unknown) => {
    if (isEventScopeError(error, scope)) throw error;
    return null;
  };
  const [dashboard, bootstrap, dues] = await Promise.all([
    ctx.client.members
      .dashboard(scope)
      .then((data) => {
        if ((!scope && data.year !== year) || data.profile.id !== ctx.claims.profileId)
          throw new Error("Dashboard identity does not match your session.");
        return data;
      })
      .catch(unavailable),
    ctx.client.members
      .bootstrap(scope)
      .then((data) => {
        if ((!scope && data.year !== year) || data.gates.year !== data.year || data.profile.id !== ctx.claims.profileId)
          throw new Error("Preparation status does not match your session.");
        return data;
      })
      .catch(unavailable),
    year === null ? Promise.resolve(null) : readMemberDues(ctx, year).catch(() => null),
  ]);
  return { dashboard, bootstrap, dues, year };
}
