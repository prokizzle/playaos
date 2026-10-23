// app/member/waivers/page.tsx
import { redirect } from "next/navigation";

import { getMemberSession } from "@/lib/playaos/session";
import { getMyMember } from "@/lib/playaos/member";
import {
  getActiveWaiver,
  getMyWaiverStatus,
  needsSigning,
  resolveApplicationId,
} from "@/lib/playaos/waiver";
import { SignWaiverForm } from "./_components/SignWaiverForm";

export const dynamic = "force-dynamic";

export default async function WaiversPage() {
  const ctx = await getMemberSession();
  if (!ctx) redirect("/sign-in?return_to=/member/waivers");

  const orgId = ctx.claims.orgId;

  // No active waiver → friendly empty state rather than the route error
  // boundary; there may simply be nothing to sign.
  const waiver = await getActiveWaiver(orgId);

  if (!waiver) {
    return (
      <section className="mx-auto max-w-2xl px-2 py-8">
        <Header />
        <p className="mt-6 text-base-content/60">
          No waiver to sign right now. Check back closer to the burn.
        </p>
      </section>
    );
  }

  const [member, status] = await Promise.all([
    getMyMember(ctx.claims.profileId).catch(() => null),
    getMyWaiverStatus(orgId, ctx.session.accessToken),
  ]);

  const mustSign = needsSigning(waiver, status);
  const reSign = !!status?.signed && status.version !== waiver.version;
  const defaultName =
    member?.name ||
    [member?.firstName, member?.lastName].filter(Boolean).join(" ").trim() ||
    ctx.claims.name ||
    "";

  // Resolve the member's applicationId server-side (required by WaiverSigner).
  const applicationId = await resolveApplicationId(ctx.claims.profileId);

  return (
    <section className="mx-auto max-w-2xl px-2 py-8">
      <Header />

      <div className="mt-6 card border border-base-300 bg-base-100">
        <div className="card-body">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="card-title text-lg">{waiver.content.title || waiver.name}</h2>
            {mustSign ? (
              <span className="badge badge-warning badge-sm">
                {reSign ? "Updated — please re-sign" : "Outstanding"}
              </span>
            ) : (
              <span className="badge badge-success badge-sm">Signed</span>
            )}
          </div>
          {waiver.content.effectiveDate && (
            <p className="text-base-content/50 text-xs">
              Effective {new Date(waiver.content.effectiveDate).toLocaleDateString()} · v
              {waiver.version}
            </p>
          )}

          <div className="mt-3 space-y-4">
            {waiver.content.sections.map((s) => (
              <div key={s.id}>
                <h3 className="font-medium text-sm">
                  {s.heading}
                  {s.required && <span className="ml-1 text-error">*</span>}
                </h3>
                <p className="mt-1 whitespace-pre-wrap text-base-content/80 text-sm">
                  {s.body}
                </p>
              </div>
            ))}
          </div>

          {mustSign ? (
            <SignWaiverForm waiverId={waiver.id} applicationId={applicationId} signerName={defaultName} />
          ) : (
            <p className="mt-4 text-sm text-base-content/70">
              You signed this waiver
              {status?.signedAt
                ? ` on ${new Date(status.signedAt).toLocaleDateString()}`
                : ""}
              . The text above is yours to re-read anytime.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

function Header() {
  return (
    <h1 className="font-display text-3xl uppercase tracking-tight text-base-content sm:text-4xl">
      Waivers
    </h1>
  );
}
