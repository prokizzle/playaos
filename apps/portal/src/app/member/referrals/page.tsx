import { headers } from "next/headers";

import { dbAdmin } from "@playa-os/db/client";
import { applications, profiles } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { applicationScopeCondition } from "@playa-os/portal-data/applications/application-scope";
import { Card } from "@playaos/ui-kit";
import { and, desc, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Users } from "lucide-react";

import { MemberScopeUnavailable } from "@/components/member-scope-unavailable";
import { MEMBER_EVENT_OPTIONS } from "@/lib/request-event-context";
import { getRequestEventScope } from "@/lib/request-event-scope";
import { buildPortalRequestUrl } from "@/lib/request-origin";

import { CopyLinkButton } from "./copy-link-button";

export default async function MemberReferralsPage() {
  const { profileId, orgId, role } = await requireOrgContext();

  // ADR-132: referrals to the selected event (or the year's single event, or the annual year).
  const scope = await getRequestEventScope({ orgId, profileId, role }, "read_member_event", MEMBER_EVENT_OPTIONS);
  if (scope.kind !== "event" && scope.kind !== "annual") {
    return (
      <div className="container space-y-6 py-6">
        <h1 className="font-bold text-2xl">Referrals</h1>
        <MemberScopeUnavailable scope={scope} action="/member/referrals" />
      </div>
    );
  }

  // Get the current user's referral code
  const profile = await dbAdmin.query.profiles.findFirst({
    where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
    columns: { referralCode: true },
  });

  if (!profile) {
    throw new Error("Profile not found");
  }

  const h = await headers();
  const referralLink = buildPortalRequestUrl(h, `/apply?ref=${encodeURIComponent(profile.referralCode ?? "")}`);

  // Applications referred by this user in the rendered scope.
  const scopeLabel = scope.kind === "event" ? scope.event.name : String(scope.year);
  const applicantProfiles = alias(profiles, "applicant_profile");
  const referrals = await dbAdmin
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
        applicationScopeCondition(orgId, {
          year: scope.year,
          eventId: scope.kind === "event" ? scope.event.id : null,
        }),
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
        {referralLink ? (
          <CopyLinkButton link={referralLink} />
        ) : (
          <p className="text-base-content/60 text-sm">Referral link unavailable for this request.</p>
        )}
      </Card>

      {/* Your Referrals */}
      {formattedReferrals.length === 0 ? (
        <Card title={`Your Referrals (${scopeLabel})`}>
          <div className="flex items-center gap-2 text-base-content/60">
            <Users className="h-4 w-4" />
            <p>No referrals yet. Share your link to get started!</p>
          </div>
        </Card>
      ) : (
        <Card title={`Your Referrals (${scopeLabel})`} noPadding>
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
