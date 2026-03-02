import { redirect } from "next/navigation";

import type { Metadata } from "next";
import { draftMode } from "next/headers";

import { LandingView } from "@/components/landing/landing-view";
import { getCampBranding } from "@/config/camp";
import { getLandingDefaults, getLandingStory } from "@/lib/sanity/landing";
import { getHeroProps, getLogoProps } from "@/lib/sanity/site-settings";
import { createClient } from "@/lib/supabase/server";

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

  const [supabase, landingStory, logo, heroImage] = await Promise.all([
    createClient(),
    getLandingStory(version),
    getLogoProps(),
    getHeroProps(),
  ]);
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const sections = landingStory?.content.sections;
  const hero = sections?.[0];

  if (!user || isDraft) {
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

  const { data: profile } = await supabase.from("profiles").select("role, status").eq("id", user.id).single();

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
