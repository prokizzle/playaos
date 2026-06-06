"use client";

import Image from "next/image";

import { Calendar, MapPin, Plane } from "lucide-react";
import { siFacebook, siInstagram, siTiktok, siX } from "simple-icons";

/** Render a simple-icons brand SVG inline at 1em size. */
function BrandIcon({ icon, label }: { icon: { path: string; title: string }; label: string }) {
  return (
    <svg viewBox="0 0 24 24" width="1em" height="1em" aria-label={label} aria-hidden="true" role="img">
      <title>{icon.title}</title>
      <path d={icon.path} fill="currentColor" />
    </svg>
  );
}

// Parse "YYYY-MM-DD" as local midnight to avoid UTC timezone shifts
function parseLocalDate(dateStr: string): Date {
  const [year, month, day] = dateStr.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function safeHref(href: string | undefined | null): string {
  if (!href) return "";
  const trimmed = href.trim();
  if (trimmed.length === 0) return "";
  if (trimmed.startsWith("//")) return "#";
  if (trimmed.startsWith("#") || trimmed.startsWith("/") || trimmed.startsWith("./") || trimmed.startsWith("../")) {
    return trimmed;
  }

  const colonIdx = trimmed.indexOf(":");
  if (colonIdx === -1) return trimmed;

  const scheme = trimmed.slice(0, colonIdx).toLowerCase();
  return scheme === "http" || scheme === "https" || scheme === "mailto" || scheme === "tel" ? trimmed : "#";
}

function socialHandle(value: string): string {
  return value.trim().replace(/^@/, "");
}

function encodedSocialHandle(value: string): string {
  return encodeURIComponent(socialHandle(value));
}

function facebookHref(value: string): string {
  const trimmed = value.trim();
  return safeHref(
    /^https:\/\//i.test(trimmed) ? trimmed : `https://facebook.com/${encodeURIComponent(socialHandle(trimmed))}`,
  );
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
  className?: string;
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
  className,
}: DirectoryProfileCardProps) {
  const currentYear = new Date().getFullYear();
  const isAdmin = role === "admin" || role === "super_admin";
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
    <div className={className}>
      {/* Header: photo + basic info */}
      <div>
        <div>{photoSrc ? <Image src={photoSrc} alt={name || "Member"} fill /> : <div aria-hidden>{initials}</div>}</div>

        <div>
          <h2>{displayName}</h2>

          {isAdmin && adminTitle && <p>{adminTitle}</p>}

          {homeCity && (
            <p>
              <MapPin aria-hidden />
              {homeCity}
            </p>
          )}

          <div>
            {customFields?.is747Alumni === true && (
              <span data-badge="747-alumni">
                <Plane aria-hidden />
                747 Alumni
              </span>
            )}
            {isAttendingThisYear && <span data-badge="attending">Attending {currentYear}</span>}
            {yearJoined && <span data-badge="member-since">Member since {yearJoined}</span>}
          </div>
        </div>
      </div>

      {bio && (
        <div>
          <h3>About</h3>
          <p>{bio}</p>
        </div>
      )}

      {hasSocials && (
        <div>
          <h3>Connect</h3>
          <div>
            {socialMedia?.instagram?.trim() && (
              <a
                href={safeHref(`https://instagram.com/${encodedSocialHandle(socialMedia.instagram)}`)}
                target="_blank"
                rel="noopener noreferrer"
              >
                <BrandIcon icon={siInstagram} label="Instagram" />
                {socialMedia.instagram.startsWith("@") ? socialMedia.instagram : `@${socialMedia.instagram}`}
              </a>
            )}
            {socialMedia?.twitter?.trim() && (
              <a
                href={safeHref(`https://x.com/${encodedSocialHandle(socialMedia.twitter)}`)}
                target="_blank"
                rel="noopener noreferrer"
              >
                <BrandIcon icon={siX} label="X (Twitter)" />
                {socialMedia.twitter.startsWith("@") ? socialMedia.twitter : `@${socialMedia.twitter}`}
              </a>
            )}
            {socialMedia?.tiktok?.trim() && (
              <a
                href={safeHref(`https://tiktok.com/@${encodedSocialHandle(socialMedia.tiktok)}`)}
                target="_blank"
                rel="noopener noreferrer"
              >
                <BrandIcon icon={siTiktok} label="TikTok" /> TikTok
              </a>
            )}
            {socialMedia?.facebook?.trim() && (
              <a href={facebookHref(socialMedia.facebook)} target="_blank" rel="noopener noreferrer">
                <BrandIcon icon={siFacebook} label="Facebook" />
                Facebook
              </a>
            )}
          </div>
        </div>
      )}

      {isAttendingThisYear && (arrivalDate || departureDate) && (
        <div>
          <h3>This Year</h3>
          <div>
            <Calendar aria-hidden />
            {arrivalDate && departureDate ? (
              <span>
                {parseLocalDate(arrivalDate).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                {" → "}
                {parseLocalDate(departureDate).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
              </span>
            ) : arrivalDate ? (
              <span>
                Arriving {parseLocalDate(arrivalDate).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
              </span>
            ) : (
              <span>
                Departing{" "}
                {parseLocalDate(departureDate ?? "").toLocaleDateString("en-US", { month: "short", day: "numeric" })}
              </span>
            )}
          </div>
        </div>
      )}

      {sortedYears.length > 0 && (
        <div>
          <h3>
            Camp History
            <span>
              ({sortedYears.length} year{sortedYears.length !== 1 ? "s" : ""})
            </span>
          </h3>
          <div>
            {sortedYears.map((year) => (
              <span key={year} data-current={year === currentYear}>
                {year}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
