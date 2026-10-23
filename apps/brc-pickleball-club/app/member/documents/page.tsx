// app/member/documents/page.tsx
import Link from "next/link";
import { redirect } from "next/navigation";

import { getMemberSession } from "@/lib/playaos/session";
import {
  getActiveWaiver,
  getMyWaiverStatus,
  needsSigning,
} from "@/lib/playaos/waiver";

export const dynamic = "force-dynamic";

export default async function DocumentsPage() {
  const ctx = await getMemberSession();
  if (!ctx) redirect("/sign-in?return_to=/member/documents");

  const orgId = ctx.claims.orgId;

  // Fetch waiver status — best-effort, surface what we can.
  let waiverStatus: {
    title: string;
    version: number;
    signed: boolean;
    needsSigning: boolean;
    reSign: boolean;
    signedAt: string | null;
  } | null = null;

  const waiver = await getActiveWaiver(orgId).catch(() => null);
  if (waiver) {
    const status = await getMyWaiverStatus(orgId, ctx.session.accessToken);
    waiverStatus = {
      title: waiver.content.title || waiver.name,
      version: waiver.version,
      signed: !!status?.signed,
      needsSigning: needsSigning(waiver, status),
      reSign: !!status?.signed && status.version !== waiver.version,
      signedAt: status?.signedAt ?? null,
    };
  }

  return (
    <section className="mx-auto max-w-2xl px-2 py-8">
      <h1 className="font-display text-3xl uppercase tracking-tight text-base-content sm:text-4xl">
        Documents
      </h1>
      <p className="mt-2 text-base-content/60 text-sm">
        Camp documents requiring your review or signature.
      </p>

      <div className="mt-6 space-y-4">
        {/* Waiver */}
        <div className="card border border-base-300 bg-base-100">
          <div className="card-body">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="card-title text-base">
                  Camp Waiver
                  {waiverStatus && (
                    <>
                      {waiverStatus.needsSigning ? (
                        <span className="badge badge-warning badge-sm ml-2">
                          {waiverStatus.reSign ? "Updated — re-sign" : "Outstanding"}
                        </span>
                      ) : (
                        <span className="badge badge-success badge-sm ml-2">Signed</span>
                      )}
                    </>
                  )}
                </h2>
                {waiverStatus && (
                  <p className="mt-1 text-base-content/60 text-xs">
                    {waiverStatus.title} · v{waiverStatus.version}
                    {waiverStatus.signedAt && !waiverStatus.needsSigning
                      ? ` · Signed ${new Date(waiverStatus.signedAt).toLocaleDateString()}`
                      : ""}
                  </p>
                )}
              </div>
              <Link
                href="/member/waivers"
                className="btn btn-ghost btn-sm"
              >
                {waiverStatus?.needsSigning ? "Review & sign" : "View"}
              </Link>
            </div>
          </div>
        </div>

        {/* Future: camp handbook, site map, etc. when PLA-747 ships */}
        <div className="card border border-dashed border-base-300 bg-base-100/50">
          <div className="card-body">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="card-title text-base text-base-content/40">
                  Camp Handbook
                </h2>
                <p className="mt-1 text-base-content/30 text-xs">
                  Coming soon — camp policies, survival guide, and more.
                </p>
              </div>
              <span className="btn btn-ghost btn-sm btn-disabled">Soon</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
