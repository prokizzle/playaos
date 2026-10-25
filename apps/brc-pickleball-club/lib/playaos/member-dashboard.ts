import "server-only";
import type { MemberBootstrap, MemberGateId } from "@playaos/api-client";
import type { DashboardChecklistItem } from "@playaos/ui";
import { readMemberCampYear, type BrcMemberContext } from "./member-context";
import { readMemberDues } from "./member-dues";

const GATES: Record<MemberGateId, { label: string; href?: string }> = {
  attendance: { label: "Confirm attendance", href: "/member/onboarding" },
  account: { label: "Review your account", href: "/member/onboarding" },
  documents: { label: "Review camp documents", href: "/member/onboarding" },
  profile: { label: "Complete your profile", href: "/member/onboarding" },
  shelter: { label: "Confirm shelter arrangements", href: "/member/onboarding" },
};
export function projectDashboardGates(bootstrap: MemberBootstrap) {
  const items: DashboardChecklistItem[] = bootstrap.gates.steps
    .filter((step) => step.status !== "not_applicable")
    .map((step) => ({
      id: step.id,
      label: GATES[step.id].label,
      status: step.status === "complete" ? "complete" : "pending",
      href: GATES[step.id].href,
      actionLabel: "Review",
    }));
  const next = bootstrap.gates.nextGate ? GATES[bootstrap.gates.nextGate] : null;
  return { items, next };
}
export async function readMemberHome(ctx: BrcMemberContext) {
  let year: number;
  try {
    year = await readMemberCampYear(ctx);
  } catch {
    return { dashboard: null, bootstrap: null, dues: null, year: null };
  }
  const [dashboard, bootstrap, dues] = await Promise.all([
    ctx.client.members
      .dashboard()
      .then((data) => {
        if (data.year !== year || data.profile.id !== ctx.claims.profileId)
          throw new Error("Dashboard identity does not match your session.");
        return data;
      })
      .catch(() => null),
    ctx.client.members
      .bootstrap()
      .then((data) => {
        if (data.year !== year || data.gates.year !== year || data.profile.id !== ctx.claims.profileId)
          throw new Error("Preparation status does not match your session.");
        return data;
      })
      .catch(() => null),
    readMemberDues(ctx, year).catch(() => null),
  ]);
  return { dashboard, bootstrap, dues, year };
}
