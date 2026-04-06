import { Suspense } from "react";

import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";

import { auth } from "@clerk/nextjs/server";
import { and, eq } from "drizzle-orm";
import type { Metadata } from "next";

import { getCampBranding } from "@/config/camp";
import { getDefaultOrgId } from "@/lib/auth/clerk";
import { APPLY_SIGNUP_DEFAULTS } from "@/lib/cms/apply";
import { getHeroProps } from "@/lib/cms/site-settings";
import { db } from "@/lib/drizzle";
import { applications, profiles } from "@/lib/drizzle/schema/schema";

import { ApplicationWizard } from "./application-wizard";
import { EmailGate } from "./components";

export function generateMetadata(): Metadata {
  const { name } = getCampBranding();
  const title = `Apply to join ${name}`;
  const description = `Submit your application to join ${name}. Tell us about yourself and why you'd like to be part of our community.`;
  return {
    title,
    description,
    openGraph: {
      title,
      description,
      images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: title }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: ["/opengraph-image"],
    },
  };
}

function ValueProposition({ heroSrc, heroAlt }: { heroSrc: string; heroAlt: string }) {
  return (
    <div className="mb-6 overflow-hidden rounded-lg border border-base-300/50 bg-base-100">
      <div className="relative h-40 w-full">
        <Image src={heroSrc} alt={heroAlt} fill className="object-cover" priority />
      </div>
      <div className="p-4">
        <p className="mb-3 font-medium text-sm">What you get as a campmate:</p>
        <ul className="space-y-1.5 text-base-content/60 text-sm">
          {APPLY_SIGNUP_DEFAULTS.perks.items.map((perk) => (
            <li key={perk.text} className="flex items-start gap-2">
              <span className="text-primary">✓</span>
              <span>{perk.text}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-base-content/60 text-xs">{APPLY_SIGNUP_DEFAULTS.perks.footer}</p>
      </div>
    </div>
  );
}

export default async function ApplyPage() {
  const hero = getHeroProps();

  const { userId: clerkUserId } = await auth();

  if (!clerkUserId) {
    return (
      <div className="w-full max-w-md sm:max-w-lg md:max-w-xl lg:max-w-2xl">
        <div className="mockup-window border border-base-300 bg-base-100 shadow-lg">
          <div className="space-y-6 bg-base-100 px-4 py-6 sm:px-6 sm:py-8 md:px-8 md:py-10">
            <div className="text-center">
              <h1 className="mb-2 font-bold text-3xl">{APPLY_SIGNUP_DEFAULTS.hero.title}</h1>
              <p className="text-base-content/80">{APPLY_SIGNUP_DEFAULTS.hero.subtitle}</p>
            </div>
            <ValueProposition heroSrc={hero.src} heroAlt={hero.alt} />
            <EmailGate />
          </div>
        </div>
        <p className="mt-4 text-center text-base-content/60 text-sm">
          {APPLY_SIGNUP_DEFAULTS.login_text}{" "}
          <Link href="/login" className="link link-primary">
            Login instead
          </Link>
        </p>
      </div>
    );
  }

  const orgId = await getDefaultOrgId();
  const currentYear = new Date().getFullYear();

  // Look up the profile by Clerk user ID
  const profile = await db.query.profiles.findFirst({
    where: and(eq(profiles.clerkUserId, clerkUserId), eq(profiles.orgId, orgId)),
    columns: { id: true, email: true },
  });

  if (profile) {
    // Check for submitted application (not draft)
    const application = await db.query.applications.findFirst({
      where: and(
        eq(applications.userId, profile.id),
        eq(applications.year, currentYear),
        eq(applications.orgId, orgId),
      ),
      columns: { status: true },
    });

    if (application && application.status !== "draft") {
      // Already submitted - redirect to status page
      redirect("/apply/status");
    }
  }

  return (
    <div className="w-full max-w-md sm:max-w-lg md:max-w-2xl lg:max-w-3xl">
      <div className="mockup-window border border-base-300 bg-base-100 shadow-lg">
        <div className="space-y-6 bg-base-100 px-4 py-6 sm:px-6 sm:py-8 md:px-8 md:py-10">
          <div className="text-center">
            <h1 className="mb-2 font-bold text-3xl">Camper Application</h1>
            <p className="text-base-content/80">Join our community for Burning Man {new Date().getFullYear()}</p>
          </div>
          <Suspense fallback={<div className="py-12 text-center text-base-content/60">Loading...</div>}>
            <ApplicationWizard />
          </Suspense>
        </div>
      </div>
    </div>
  );
}
