import { draftMode } from "next/headers";
import { redirect } from "next/navigation";

import { auth } from "@clerk/nextjs/server";
import { eq } from "drizzle-orm";
import type { Metadata } from "next";

import { LandingView } from "@/components/landing/landing-view";
import { getCampBranding } from "@/config/camp";
import { db } from "@/lib/drizzle";
import { profiles } from "@/lib/drizzle/schema/schema";
import { getLandingDefaults, getLandingStory } from "@/lib/sanity/landing";
import { getHeroProps, getLogoProps } from "@/lib/sanity/site-settings";

function getLandingDescription(): string {
  return "Join our participatory pickleball community at Burning Man — games, community, and play.";
}

export function generateMetadata(): Metadata {
  const { name, campType } = getCampBranding();
  return {
    title: `Home | ${name}`,
    description: getLandingDescription(),
  };
}

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const isDraft = params.draft === "true" || (await draftMode()).isEnabled;
  const version = isDraft ? ("draft" as const) : ("published" as const);

  const [{ userId: clerkUserId }, landingStory, logo, heroImage] = await Promise.all([
    auth(),
    getLandingStory(version),
    getLogoProps(),
    getHeroProps(),
  ]);

  const sections = landingStory?.content.sections;
  const hero = sections?.[0];

  if (!clerkUserId || isDraft) {
    const d = getLandingDefaults().hero;
    const title = (hero?.title ?? d.title) as string;
    const subtitle = (hero?.subtitle ?? d.subtitle) as string;
    const description = (hero?.description ?? d.description) as string;
    const perks: string[] = hero
      ? [
          (hero.perk_1 ?? d.perks[0]) as string,
          (hero.perk_2 ?? d.perks[1]) as string,
          (hero.perk_3 ?? d.perks[2]) as string,
        ]
      : d.perks;
    const applyButtonText = (hero?.apply_button_text ?? d.apply_button_text) as string;
    const loginButtonText = (hero?.login_button_text ?? d.login_button_text) as string;
    const statusText = (hero?.status_text ?? d.status_text) as string;
    const statusLinkText = (hero?.status_link_text ?? d.status_link_text) as string;

    return (
      <LandingView
        title={title}
        subtitle={subtitle}
        description={description}
        perks={perks}
        applyButtonText={applyButtonText}
        loginButtonText={loginButtonText}
        statusText={statusText}
        statusLinkText={statusLinkText}
        logoSrc={logo.src}
        heroSrc={heroImage.src}
      />
    );
  }

  const profile = await db.query.profiles.findFirst({
    where: eq(profiles.clerkUserId, clerkUserId),
    columns: { role: true, status: true },
  });

  if (!profile) {
    redirect("/apply");
  }

  if (profile.status === "pending") {
    redirect("/apply/status");
  }

  if (profile.role === "admin") {
    redirect("/admin/dashboard");
  }

  redirect("/member/dashboard");
}
