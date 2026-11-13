import { cookies } from "next/headers";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";

import { MemberDashboard } from "@playaos/ui-kit";
import { Copy, UtensilsCrossed } from "lucide-react";

import { uploadPhoto } from "@/app/(portal)/member/profile/actions";
import { ProfileCard } from "@/components/dashboard/profile-card";
import { ScopeReloadNotice, ShellScopeMatch } from "@/components/member/shell-scope";
import { getGravatarUrl } from "@/lib/gravatar";
import { formatMeetingDateShort } from "@/lib/meeting-time";
import { getPlayaos } from "@/lib/playaos";
import { hrefInScope } from "@/lib/playaos/event-selection";
import { loadInSelectedScope } from "@/lib/playaos/member-page-scope";
import { getMemberToken } from "@/lib/playaos/token";

import { PhotoGateStep } from "../onboarding/photo-gate-step";
import { dashboardDisplayData, dashboardWidgets } from "./dashboard-widgets";

export default async function DashboardPage() {
  const token = await getMemberToken();
  if (!token) redirect("/login");
  // A fresh layout renders the event picker in place of this page when no event is chosen yet; a
  // retained one still shows its shell, so this page shows the reload notice, never nothing.
  const domains = getPlayaos(token);
  const loaded = await loadInSelectedScope(domains, (scope) => domains.memberPortal.getDashboard(scope));
  if (loaded.kind === "pick") return <ScopeReloadNotice />;
  const dashboard = loaded.value;
  const { profile, yearsAttended, gateStatuses } = dashboard;
  // Every in-app link keeps the scope this page was read for (#2522 review, r4563980042).
  const pin = (href: string) => hrefInScope(href, loaded.scope);
  const widgets = dashboardWidgets(dashboard, loaded.scope);
  const cookieStore = await cookies();
  const photoGateSkipped = cookieStore.get("photo_gate_skipped")?.value === "1";

  const referralLink = profile.referral_code
    ? `${process.env.NEXT_PUBLIC_APP_URL || "https://wafflecamp.com"}/apply?ref=${profile.referral_code}`
    : null;

  // The layout kept from before a soft navigation may be for another scope: never show this page
  // under its gates, reload both instead (#2509 review, r4559518328).
  return (
    <ShellScopeMatch scope={loaded.scope}>
      <MemberDashboard
        data={dashboard.publicDashboard ?? dashboardDisplayData(dashboard)}
        {...widgets}
        formatMeetingDate={formatMeetingDateShort}
        links={{
          profile: pin("/member/profile"),
          shifts: pin("/member/shifts"),
          dates: pin("/member/important-dates"),
          meetings: pin("/member/meetings"),
          documents: pin("/member/documents"),
        }}
        header={
          <div className="flex items-center justify-between overflow-hidden rounded-xl bg-gradient-to-br from-primary/20 to-secondary/20 p-6">
            <div>
              <h1 className="font-bold text-3xl">Welcome back, {(profile.name || "").split(" ")[0]}!</h1>
              <p className="text-base-content/60">Here&apos;s your camp status</p>
            </div>
            <Image
              src="/images/mascots/acid-cat-1.webp"
              alt=""
              width={1800}
              height={1800}
              className="hidden h-32 w-32 object-contain sm:block lg:h-40 lg:w-40"
            />
          </div>
        }
        profileSummary={
          <ProfileCard
            name={profile.name ?? ""}
            firstName={(profile as { first_name?: string }).first_name || profile.name?.split(" ")[0] || ""}
            playaName={(profile as { playa_name?: string }).playa_name}
            homeCity={(profile as { home_city?: string }).home_city}
            bio={(profile as { bio?: string }).bio}
            yearsAttended={yearsAttended}
            photoUrl={profile.profile_photo_path}
            gravatarUrl={getGravatarUrl(profile.email, 96, "404")}
            href={pin("/member/profile")}
          />
        }
        afterGettingStarted={
          gateStatuses.photo.status === "locked" && !photoGateSkipped ? (
            <PhotoGateStep actions={{ uploadPhoto }} />
          ) : undefined
        }
        footer={
          <>
            {/* Dietary Info */}
            <DietaryInfoCard
              restrictions={profile.dietary_restrictions || []}
              otherAllergies={(profile as Record<string, unknown>).other_allergies as string | null}
              hasEpipen={profile.has_epipen || false}
              profileHref={pin("/member/profile")}
            />

            {/* Referral Link */}
            {referralLink && (
              <div className="card bg-base-100 shadow">
                <div className="card-body">
                  <h2 className="card-title">Your Referral Link</h2>
                  <p className="text-base-content/60">Share this link to invite friends to camp</p>
                  <div className="flex gap-2">
                    <code className="flex-1 overflow-hidden text-ellipsis rounded bg-base-200 px-3 py-2 text-sm">
                      {referralLink}
                    </code>
                    <button type="button" className="btn btn-outline btn-square">
                      <Copy className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </>
        }
      />
    </ShellScopeMatch>
  );
}

const DIETARY_LABELS: Record<string, string> = {
  vegan: "Vegan",
  vegetarian: "Vegetarian",
  gluten_free: "Gluten-free",
  dairy_free: "Dairy-free",
  nut_allergy: "Nut allergy",
  none: "None",
};

function DietaryInfoCard({
  restrictions,
  otherAllergies,
  hasEpipen,
  profileHref,
}: {
  restrictions: string[];
  otherAllergies: string | null;
  hasEpipen: boolean;
  profileHref: string;
}) {
  const hasRestrictions = restrictions.length > 0 && !restrictions.includes("none");
  const hasOther = !!otherAllergies;

  if (!hasRestrictions && !hasOther && !hasEpipen) return null;

  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body">
        <div className="flex items-center justify-between">
          <h2 className="card-title flex items-center gap-2">
            <UtensilsCrossed className="h-5 w-5" />
            Your Dietary Info
          </h2>
          <Link href={profileHref} className="link link-primary text-sm">
            Edit
          </Link>
        </div>
        <p className="text-base-content/60 text-sm">
          The kitchen team uses this to plan meals. Make sure it&apos;s up to date!
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {hasRestrictions &&
            restrictions.map((r) => (
              <span key={r} className="badge badge-outline">
                {DIETARY_LABELS[r] || r}
              </span>
            ))}
          {hasOther && <span className="badge badge-warning badge-outline">{otherAllergies}</span>}
          {hasEpipen && <span className="badge badge-error">Carries EpiPen</span>}
        </div>
      </div>
    </div>
  );
}
