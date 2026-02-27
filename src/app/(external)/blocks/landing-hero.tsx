"use client";

import Image from "next/image";
import Link from "next/link";

import { DEFAULT_CAMP_ASSETS } from "@/config/camp";
import { blokText, getLandingDefaults, type LandingBlok } from "@/lib/sanity/landing";

interface LandingHeroBlokProps {
  blok: LandingBlok;
  dashboardHref?: string | null;
}

export function LandingHeroBlok({ blok, dashboardHref }: LandingHeroBlokProps) {
  const d = getLandingDefaults().hero;
  const title = blokText(blok, "title", d.title);
  const subtitle = blokText(blok, "subtitle", d.subtitle);
  const description = blokText(blok, "description", d.description);
  const perk1 = blokText(blok, "perk_1", d.perks[0]);
  const perk2 = blokText(blok, "perk_2", d.perks[1]);
  const perk3 = blokText(blok, "perk_3", d.perks[2]);
  const applyButtonText = blokText(blok, "apply_button_text", d.apply_button_text);
  const loginButtonText = blokText(blok, "login_button_text", d.login_button_text);
  const statusText = blokText(blok, "status_text", d.status_text);
  const statusLinkText = blokText(blok, "status_link_text", d.status_link_text);

  return (
    <div>
      {/* Hero section */}
      <div className="text-center">
        <h1 className="mb-2 font-bold text-3xl">{title}</h1>
        <p className="text-base-content/80">{subtitle}</p>
      </div>

      {/* Camp photo */}
      <div className="overflow-hidden rounded-lg">
        <div className="relative h-48 w-full">
          <Image src={DEFAULT_CAMP_ASSETS.campPhoto} alt="Camp at Burning Man" fill className="object-cover" priority />
        </div>
      </div>

      {/* About */}
      <div className="space-y-3 text-center">
        <p className="text-base-content/80 text-sm">{description}</p>
        <ul className="space-y-1 text-base-content/60 text-sm">
          <li>{perk1}</li>
          <li>{perk2}</li>
          <li>{perk3}</li>
        </ul>
      </div>

      {/* CTA buttons */}
      <div className="space-y-3">
        <Link href="/apply" className="btn btn-primary btn-block">
          {applyButtonText}
        </Link>
        {dashboardHref ? (
          <Link href={dashboardHref} className="btn btn-outline btn-block">
            Go to Dashboard
          </Link>
        ) : (
          <Link href="/login" className="btn btn-outline btn-block">
            {loginButtonText}
          </Link>
        )}
      </div>

      {/* Check status link */}
      {!dashboardHref && (
        <p className="text-center text-base-content/60 text-sm">
          {statusText}{" "}
          <Link href="/apply/status" className="link link-primary">
            {statusLinkText}
          </Link>
        </p>
      )}
    </div>
  );
}
