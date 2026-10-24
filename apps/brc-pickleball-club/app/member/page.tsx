// app/member/page.tsx
import Link from "next/link";
import { redirect } from "next/navigation";

import { getMemberSession } from "@/lib/playaos/session";
import { getMyMember, getMyDues, outstandingBalance } from "@/lib/playaos/member";
import { getActiveWaiver, getMyWaiverStatus, needsSigning } from "@/lib/playaos/waiver";
import { PayDuesButton } from "./_components/PayDuesButton";

export const dynamic = "force-dynamic";

export default async function MemberHomePage() {
  // The layout already gates /member, but the page needs the userId (claim
  // `sub`) to fetch this member's own record + dues.
  const ctx = await getMemberSession();
  if (!ctx) redirect("/sign-in?return_to=/member");

  const userId = ctx.claims.profileId;
  const [member, duesRead] = await Promise.all([
    getMyMember(userId),
    getMyDues(ctx)
      .then((rows) => ({ rows, unavailable: false }))
      .catch(() => ({ rows: [], unavailable: true })),
  ]);

  // Waiver outstanding state for the index card — best-effort, never blocks.
  const waiver = await getActiveWaiver(ctx.claims.orgId);
  const waiverOutstanding =
    waiver
      ? needsSigning(waiver, await getMyWaiverStatus(ctx.claims.orgId, ctx.session.accessToken))
      : null;

  const dues = duesRead.rows;
  const owed = duesRead.unavailable ? null : outstandingBalance(dues);
  const duesStatus = dues[0]?.paymentStatus ?? null;
  const displayName =
    member.name ?? [member.firstName, member.lastName].filter(Boolean).join(" ").trim();

  return (
    <section className="mx-auto max-w-2xl px-2 py-8">
      <h1 className="font-display text-3xl uppercase tracking-tight text-base-content sm:text-4xl">
        Member Portal
      </h1>
      <p className="mt-2 text-base-content/60">
        Welcome{displayName ? `, ${displayName}` : ""}.
      </p>

      <div className="mt-8 grid gap-4">
        {/* Profile summary */}
        <div className="card border border-base-300 bg-base-100">
          <div className="card-body">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="card-title text-base">Profile</h2>
              <Link href="/member/profile" className="btn btn-ghost btn-xs">
                Edit
              </Link>
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
              <dt className="text-base-content/50">Name</dt>
              <dd>{displayName || "—"}</dd>
              <dt className="text-base-content/50">Email</dt>
              <dd>{member.email ?? "—"}</dd>
              {member.role && (
                <>
                  <dt className="text-base-content/50">Role</dt>
                  <dd className="capitalize">{member.role}</dd>
                </>
              )}
              {member.status && (
                <>
                  <dt className="text-base-content/50">Status</dt>
                  <dd className="capitalize">{member.status}</dd>
                </>
              )}
            </dl>
          </div>
        </div>

        {/* Dues */}
        <div className="card border border-base-300 bg-base-100">
          <div className="card-body">
            <h2 className="card-title text-base">Dues</h2>
            {owed === null ? (
              <p role="status" className="text-base-content/60 text-sm">
                Dues are temporarily unavailable. Please reload this page or contact your camp organizers.
              </p>
            ) : dues.length === 0 ? (
              <p className="text-base-content/60 text-sm">No dues on record.</p>
            ) : owed > 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm">
                  <span className="badge badge-warning badge-sm mr-2 align-middle">
                    {duesStatus ?? "outstanding"}
                  </span>
                  Balance due: <span className="font-semibold">${owed}</span>
                </p>
                <PayDuesButton amount={owed} ownerKey={`${ctx.claims.orgId}:${ctx.claims.profileId}`} />
              </div>
            ) : duesStatus === "paid" ? (
              <p className="text-sm">
                <span className="badge badge-success badge-sm mr-2 align-middle">paid</span>
                You&apos;re all paid up. Thank you!
              </p>
            ) : (
              <p className="text-base-content/60 text-sm">No balance currently due.</p>
            )}
          </div>
        </div>

        {/* Waivers */}
        <div className="card border border-base-300 bg-base-100">
          <div className="card-body">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="card-title text-base">
                Waivers
                {waiverOutstanding === true && (
                  <span className="badge badge-warning badge-sm ml-2 align-middle">
                    Action needed
                  </span>
                )}
                {waiverOutstanding === false && (
                  <span className="badge badge-success badge-sm ml-2 align-middle">
                    Signed
                  </span>
                )}
              </h2>
              <Link href="/member/waivers" className="btn btn-ghost btn-sm">
                {waiverOutstanding ? "Review & sign" : "View"}
              </Link>
            </div>
            <p className="text-base-content/60 text-sm">
              {waiverOutstanding === true
                ? "You have a waiver to review and sign before the burn."
                : waiverOutstanding === false
                  ? "Your camp waiver is signed."
                  : "Review required camp waivers here."}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
