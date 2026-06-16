import { headers } from "next/headers";

import { db } from "@playa-os/db/client";
import { applications, profiles } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { Card } from "@playaos/ui-kit";
import { and, desc, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Users } from "lucide-react";

import { CopyLinkButton } from "./copy-link-button";

export default async function MemberReferralsPage() {
  const { profileId, orgId } = await requireOrgContext();

  // Get the current user's referral code
  const profile = await db.query.profiles.findFirst({
    where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
    columns: { referralCode: true },
  });

  if (!profile) {
    throw new Error("Profile not found");
  }

  // Derive the camp's public origin from the request — the portal is multi-tenant
  // ({slug}.playaos.app) and `getCampBranding().appUrl` is a single build-time
  // env, so SSR-rendering it here would leak the VERCEL_URL fallback or point at
  // the wrong camp.
  //
  // In prod we want the canonical org host (`x-org-host`, set by the portal
  // Next.js middleware at `apps/portal/src/middleware.ts:166`). In dev that
  // header is `dev.playaos.app` (synthesized from localhost) with no port, so we
  // can't reach it — fall back to the raw `host` header which still carries the
  // real `localhost:3000` (or `wafflecamp.playaos.local`) the browser used.
  //
  // Protocol comes from `x-forwarded-proto` when the proxy sets it (Vercel +
  // Caddy both do); otherwise we infer from the raw host.
  const h = await headers();
  const rawHost = h.get("host") ?? "";
  // Dev detection matches the middleware: localhost, 127.0.0.1, or any `.local`
  // host (the `*.playaos.local` Caddy setup). In dev keep the raw host so the
  // port survives — `x-org-host` is portless (e.g. `dev.playaos.app`).
  const isDev = rawHost.startsWith("localhost") || rawHost.startsWith("127.0.0.1") || rawHost.includes(".local");
  const orgHost = h.get("x-org-host") ?? "";
  const linkHost = isDev ? rawHost : orgHost || rawHost;
  const forwardedProto = h.get("x-forwarded-proto")?.split(",")[0]?.trim();
  // `||` not `??` — empty header value falls through to inference, not "".
  // Direct-to-Next dev (no Caddy) keeps the port and runs http; Caddy SSL +
  // prod set `x-forwarded-proto` correctly and win over the inference.
  const protocol = forwardedProto || (isDev && rawHost.includes(":") ? "http" : "https");
  const referralLink = `${protocol}://${linkHost}/apply?ref=${encodeURIComponent(profile.referralCode ?? "")}`;

  // Get applications referred by this user
  const currentYear = new Date().getFullYear();

  const applicantProfiles = alias(profiles, "applicant_profile");
  const referrals = await db
    .select({
      id: applications.id,
      status: applications.status,
      createdAt: applications.createdAt,
      applicantName: applicantProfiles.name,
    })
    .from(applications)
    .leftJoin(applicantProfiles, eq(applications.userId, applicantProfiles.id))
    .where(
      and(
        eq(applications.referredByUserId, profileId),
        eq(applications.year, currentYear),
        eq(applications.orgId, orgId),
      ),
    )
    .orderBy(desc(applications.createdAt));

  // Format names for privacy: "Jane D."
  const formattedReferrals = referrals.map((r) => {
    const fullName = r.applicantName || "Unknown";
    const parts = fullName.split(" ");
    const displayName = parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : parts[0];

    return {
      id: r.id,
      displayName,
      status: r.status ?? "pending",
      createdAt: r.createdAt,
    };
  });

  return (
    <div className="container space-y-6 py-6">
      <h1 className="font-bold text-2xl">Referrals</h1>

      {/* How Referrals Work */}
      <Card title="How Referrals Work">
        <ul className="list-inside list-disc space-y-1 text-base-content/70">
          <li>Share your unique referral link with friends</li>
          <li>When someone applies through your link, they&apos;re automatically tagged as your referral</li>
          <li>Referred applicants get a boost in the review process</li>
        </ul>
      </Card>

      {/* Your Referral Link */}
      <Card title="Your Referral Link">
        <p className="text-base-content/60">Share this link to invite friends to camp</p>
        <CopyLinkButton link={referralLink} />
      </Card>

      {/* Your Referrals */}
      {formattedReferrals.length === 0 ? (
        <Card title={`Your Referrals (${currentYear})`}>
          <div className="flex items-center gap-2 text-base-content/60">
            <Users className="h-4 w-4" />
            <p>No referrals yet. Share your link to get started!</p>
          </div>
        </Card>
      ) : (
        <Card title={`Your Referrals (${currentYear})`} noPadding>
          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Status</th>
                  <th>Applied</th>
                </tr>
              </thead>
              <tbody>
                {formattedReferrals.map((r) => (
                  <tr key={r.id}>
                    <td>{r.displayName}</td>
                    <td>
                      <StatusBadge status={r.status} />
                    </td>
                    <td className="text-base-content/60">
                      {r.createdAt ? new Date(r.createdAt).toLocaleDateString() : "---"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const badgeClass: Record<string, string> = {
    draft: "badge-ghost",
    pending: "badge-warning",
    invite_sent: "badge-info",
    interviewed: "badge-info",
    approved: "badge-success",
    rejected: "badge-error",
    waitlisted: "badge-warning",
  };

  const labels: Record<string, string> = {
    draft: "Draft",
    pending: "Pending",
    invite_sent: "Vibe Check Invite Sent",
    interviewed: "Vibe Check Complete",
    approved: "Approved",
    rejected: "Not Accepted",
    waitlisted: "Waitlisted",
  };

  return <span className={`badge ${badgeClass[status] || "badge-ghost"}`}>{labels[status] || status}</span>;
}
