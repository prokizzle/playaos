import { redirect } from "next/navigation";

import { Users } from "lucide-react";

import { redirectToPortalInSelectedScope } from "@/components/member/selected-scope-portal-redirect";
import { globalBackend } from "@/lib/playaos/flag";
import { getProfileById } from "@/lib/queries";
import { createClient, createServiceClient } from "@/lib/supabase/server";

import { CopyLinkButton } from "./copy-link-button";

export default async function MemberReferralsPage() {
  // The portal page reads the request's event scope: open it in the scope this shell renders (#2522 review).
  if (globalBackend() === "playaos") return redirectToPortalInSelectedScope("/member/referrals");
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // Get the current user's referral code
  const { data: profile } = await getProfileById(supabase, user.id, "referral_code");

  if (!profile) redirect("/login");

  const referralLink = `${process.env.NEXT_PUBLIC_APP_URL || "https://wafflecamp.com"}/apply?ref=${profile.referral_code}`;

  // Get applications referred by this user (use service client to bypass RLS)
  const serviceClient = createServiceClient();
  const currentYear = new Date().getFullYear();

  const { data: referrals } = await serviceClient
    .from("applications")
    .select(
      `
      id,
      status,
      created_at,
      profile:profiles!applications_user_id_fkey(name)
    `,
    )
    .eq("referred_by_user_id", user.id)
    .eq("year", currentYear)
    .order("created_at", { ascending: false });

  // Format names for privacy: "Jane D."
  const formattedReferrals = (referrals || []).map((r) => {
    const profileData = r.profile as { name?: string } | null;
    const fullName = profileData?.name || "Unknown";
    const parts = fullName.split(" ");
    const displayName = parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : parts[0];

    return {
      id: r.id,
      displayName,
      status: r.status ?? "pending",
      createdAt: r.created_at,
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
                        {r.createdAt ? new Date(r.createdAt).toLocaleDateString() : "—"}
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
