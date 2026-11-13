import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { ArrowLeft } from "lucide-react";

import { DirectoryProfileCard } from "@/components/member/directory-profile-card";
import { redirectToPortalInSelectedScope } from "@/components/member/selected-scope-portal-redirect";
import { getGravatarUrl } from "@/lib/gravatar";
import { globalBackend } from "@/lib/playaos/flag";
import { getCampYear, getYearsAttended } from "@/lib/queries/camp-years";
import { createClient } from "@/lib/supabase/server";

export default async function MemberDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // The portal profile is event-scoped: open it in the scope this shell renders (#2522 review, r4563613192).
  if (globalBackend() === "playaos")
    return redirectToPortalInSelectedScope(`/member/directory/${encodeURIComponent(id)}`);
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  // Don't allow viewing your own profile here - redirect to profile page
  if (user.id === id) {
    redirect("/member/profile");
  }

  const currentYear = new Date().getFullYear();

  // Fetch profile and camp year data in parallel
  const [profileResult, campYearResult, yearsAttended] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", id).in("role", ["member", "admin"]).single(),
    getCampYear(supabase, id, currentYear),
    getYearsAttended(supabase, id),
  ]);

  const member = profileResult.data;
  const campYear = campYearResult.data;

  if (profileResult.error || !member) {
    notFound();
  }

  const teamName = null;

  const gravatarUrl = getGravatarUrl(member.email, 256);
  const nameParts = (member.name || "").trim().split(/\s+/);
  const shortName =
    nameParts.length <= 1 ? nameParts[0] || "Unknown" : `${nameParts[0]} ${nameParts[nameParts.length - 1][0]}.`;
  const preference = member.directory_name_display ?? "name";
  const displayName =
    preference === "playa_name"
      ? member.playa_name?.trim() || shortName
      : preference === "both"
        ? member.playa_name?.trim()
          ? `${shortName} "${member.playa_name.trim()}"`
          : shortName
        : shortName;

  const socialMedia = (member.social_media ?? {}) as {
    instagram?: string;
    twitter?: string;
    tiktok?: string;
    facebook?: string;
  };
  const showSocials = member.show_socials_in_directory === true;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      {/* Back link */}
      <Link href="/member/directory" className="btn btn-ghost btn-sm gap-2">
        <ArrowLeft className="h-4 w-4" />
        Back to Directory
      </Link>

      <DirectoryProfileCard
        name={displayName}
        profilePhotoPath={member.profile_photo_path}
        gravatarUrl={gravatarUrl}
        bio={member.bio}
        homeCity={member.home_city}
        teamName={teamName}
        role={member.role}
        is747Alumni={member.is_747_alumni}
        isAttendingThisYear={campYear !== null}
        yearJoined={member.year_joined}
        yearsAttended={yearsAttended}
        arrivalDate={campYear?.arrival_date ?? null}
        departureDate={campYear?.departure_date ?? null}
        socialMedia={socialMedia}
        showSocialsInDirectory={showSocials}
      />
    </div>
  );
}
