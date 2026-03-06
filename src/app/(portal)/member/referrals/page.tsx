import { and, desc, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Users } from "lucide-react";

import { getCampBranding } from "@/config/camp";
import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { applications, profiles } from "@/lib/drizzle/schema/schema";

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

  const referralLink = `${getCampBranding().appUrl}/apply?ref=${profile.referralCode}`;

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
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">How Referrals Work</h2>
          <ul className="list-inside list-disc space-y-1 text-base-content/70">
            <li>Share your unique referral link with friends</li>
            <li>When someone applies through your link, they&apos;re automatically tagged as your referral</li>
            <li>Referred applicants get a boost in the review process</li>
          </ul>
        </div>
      </div>

      {/* Your Referral Link */}
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Your Referral Link</h2>
          <p className="text-base-content/60">Share this link to invite friends to camp</p>
          <CopyLinkButton link={referralLink} />
        </div>
      </div>

      {/* Your Referrals */}
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title flex items-center gap-2">
            <Users className="h-5 w-5" />
            Your Referrals ({currentYear})
          </h2>

          {formattedReferrals.length === 0 ? (
            <p className="text-base-content/60">No referrals yet. Share your link to get started!</p>
          ) : (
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
          )}
        </div>
      </div>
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
    invite_sent: "Interview Invited",
    interviewed: "Interviewed",
    approved: "Approved",
    rejected: "Not Accepted",
    waitlisted: "Waitlisted",
  };

  return <span className={`badge ${badgeClass[status] || "badge-ghost"}`}>{labels[status] || status}</span>;
}
