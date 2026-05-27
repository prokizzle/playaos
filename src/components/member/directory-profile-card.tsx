"use client";

import Image from "next/image";

import { Button, Card } from "@playaos/ui-kit";
import { Calendar, Link2, MapPin, Plane } from "lucide-react";

/** Format a date-only (YYYY-MM-DD) value as a local short date, avoiding the UTC day-shift
 *  that `new Date("YYYY-MM-DD")` causes in negative-offset time zones. */
function formatAttendanceDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  const date = match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export interface DirectoryProfileCardProps {
  name: string | null;
  profilePhotoPath: string | null;
  gravatarUrl: string | null;
  bio: string | null;
  homeCity: string | null;
  adminTitle: string | null;
  role: string | null;
  customFields: Record<string, unknown> | null;
  isAttendingThisYear: boolean | null;
  yearJoined: number | null;
  yearsAttended: number[] | null;
  arrivalDate: string | null;
  departureDate: string | null;
  socialMedia: { instagram?: string; twitter?: string; tiktok?: string; facebook?: string } | null;
  showSocialsInDirectory: boolean | null;
  /** When true, shows full name (your own preview). When false, shows "First L." for non-admins. */
  isPreview?: boolean;
}

export function DirectoryProfileCard({
  name,
  profilePhotoPath,
  gravatarUrl,
  bio,
  homeCity,
  adminTitle,
  role,
  customFields,
  isAttendingThisYear,
  yearJoined,
  yearsAttended,
  arrivalDate,
  departureDate,
  socialMedia,
  showSocialsInDirectory,
  isPreview: _isPreview = false,
}: DirectoryProfileCardProps) {
  // Derive the camp year from attendance data when available, not the client clock.
  const currentYear = arrivalDate ? Number(arrivalDate.slice(0, 4)) : new Date().getFullYear();
  const isAdmin = role === "admin" || role === "super_admin";

  // Name is now pre-formatted by the caller (display name with preference applied)
  const displayName = name;

  const hasSocials = showSocialsInDirectory && socialMedia && Object.values(socialMedia).some((v) => v?.trim());
  const sortedYears = [...(yearsAttended || [])].sort((a, b) => b - a);

  const photoSrc = profilePhotoPath || gravatarUrl || "";
  const initials = name
    ?.split(" ")
    .map((n) => n[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);

  return (
    <Card className="shadow-sm">
      {/* Header with photo and basic info */}
      <div className="flex flex-col items-center gap-6 sm:flex-row sm:items-start">
        {/* Large avatar */}
        <div className="avatar">
          <div className="relative w-32 rounded-full ring ring-primary ring-offset-2 ring-offset-base-100 sm:w-40">
            {photoSrc ? (
              <Image src={photoSrc} alt={name || "Member"} fill className="rounded-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-base-200 text-4xl">{initials}</div>
            )}
          </div>
        </div>

        {/* Name, title, badges */}
        <div className="flex-1 text-center sm:text-left">
          <h2 className="font-bold text-3xl">{displayName}</h2>

          {isAdmin && adminTitle && <p className="mt-1 font-medium text-lg text-primary">{adminTitle}</p>}

          {homeCity && (
            <p className="mt-1 flex items-center gap-1 text-base-content/60">
              <MapPin className="h-4 w-4" />
              {homeCity}
            </p>
          )}

          {/* Badges */}
          <div className="mt-3 flex flex-wrap justify-center gap-2 sm:justify-start">
            {customFields?.is747Alumni === true && (
              <span className="badge badge-secondary gap-1">
                <Plane className="h-3 w-3" />
                747 Alumni
              </span>
            )}
            {isAttendingThisYear && <span className="badge badge-success">Attending {currentYear}</span>}
            {yearJoined && <span className="badge badge-outline">Member since {yearJoined}</span>}
          </div>
        </div>
      </div>

      {/* Bio */}
      {bio && (
        <div className="mt-6">
          <h3 className="mb-2 font-semibold text-lg">About</h3>
          <p className="whitespace-pre-wrap text-base-content/80">{bio}</p>
        </div>
      )}

      {/* Social Media Links */}
      {hasSocials && (
        <div className="mt-6">
          <h3 className="mb-2 font-semibold text-lg">Connect</h3>
          <div className="flex flex-wrap gap-3">
            {socialMedia?.instagram?.trim() &&
              (() => {
                const handle = socialMedia.instagram.trim().replace(/^@/, "");
                return (
                  <Button asChild variant="outline" size="sm" className="gap-2">
                    <a
                      href={`https://instagram.com/${handle}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Open Instagram profile for @${handle}`}
                    >
                      <Link2 className="h-4 w-4" />
                      Instagram · @{handle}
                    </a>
                  </Button>
                );
              })()}
            {socialMedia?.twitter?.trim() &&
              (() => {
                const handle = socialMedia.twitter.trim().replace(/^@/, "");
                return (
                  <Button asChild variant="outline" size="sm" className="gap-2">
                    <a
                      href={`https://x.com/${handle}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Open X / Twitter profile for @${handle}`}
                    >
                      <Link2 className="h-4 w-4" />X / Twitter · @{handle}
                    </a>
                  </Button>
                );
              })()}
            {socialMedia?.tiktok?.trim() &&
              (() => {
                const handle = socialMedia.tiktok.trim().replace(/^@/, "");
                return (
                  <Button asChild variant="outline" size="sm" className="gap-2">
                    <a
                      href={`https://tiktok.com/@${handle}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Open TikTok profile for @${handle}`}
                    >
                      TikTok
                    </a>
                  </Button>
                );
              })()}
            {socialMedia?.facebook?.trim() &&
              (() => {
                const fb = socialMedia.facebook.trim();
                // Only preserve a real facebook.com HTTPS URL verbatim; otherwise treat the value as a handle
                // so a member can't render an arbitrary external URL behind a "Facebook" label.
                const href = /^https:\/\/(www\.)?facebook\.com\//i.test(fb)
                  ? fb
                  : `https://facebook.com/${encodeURIComponent(fb.replace(/^@/, ""))}`;
                return (
                  <Button asChild variant="outline" size="sm" className="gap-2">
                    <a href={href} target="_blank" rel="noopener noreferrer" aria-label="Open Facebook profile">
                      <Link2 className="h-4 w-4" />
                      Facebook
                    </a>
                  </Button>
                );
              })()}
          </div>
        </div>
      )}

      {/* Attendance info for current year */}
      {isAttendingThisYear && (arrivalDate || departureDate) && (
        <div className="mt-6">
          <h3 className="mb-2 font-semibold text-lg">This Year</h3>
          <div className="flex items-center gap-2 text-base-content/70">
            <Calendar className="h-4 w-4" />
            {arrivalDate && departureDate ? (
              <span>
                {formatAttendanceDate(arrivalDate)}
                {" → "}
                {formatAttendanceDate(departureDate)}
              </span>
            ) : arrivalDate ? (
              <span>Arriving {formatAttendanceDate(arrivalDate)}</span>
            ) : (
              <span>Departing {formatAttendanceDate(departureDate ?? "")}</span>
            )}
          </div>
        </div>
      )}

      {/* Years attended */}
      {sortedYears.length > 0 && (
        <div className="mt-6">
          <h3 className="mb-2 font-semibold text-lg">
            Camp History
            <span className="ml-2 font-normal text-base-content/60 text-sm">
              ({sortedYears.length} year{sortedYears.length !== 1 ? "s" : ""})
            </span>
          </h3>
          <div className="flex flex-wrap gap-2">
            {sortedYears.map((year) => (
              <span key={year} className={`badge ${year === currentYear ? "badge-primary" : "badge-outline"}`}>
                {year}
              </span>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}
