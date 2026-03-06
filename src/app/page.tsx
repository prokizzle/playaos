import { redirect } from "next/navigation";

import { auth } from "@clerk/nextjs/server";
import { eq } from "drizzle-orm";
import type { Metadata } from "next";

import { LandingView } from "@/components/landing/landing-view";
import { getCampBranding } from "@/config/camp";
import { db } from "@/lib/drizzle";
import { profiles } from "@/lib/drizzle/schema/schema";
import { getLandingDefaults } from "@/lib/cms/landing";
import { getHeroProps, getLogoProps } from "@/lib/cms/site-settings";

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
  const [{ userId: clerkUserId }, logo, heroImage] = await Promise.all([auth(), getLogoProps(), getHeroProps()]);

  if (!clerkUserId) {
    const d = getLandingDefaults().hero;

    return (
      <LandingView
        title={d.title}
        subtitle={d.subtitle}
        description={d.description}
        perks={d.perks}
        applyButtonText={d.apply_button_text}
        loginButtonText={d.login_button_text}
        statusText={d.status_text}
        statusLinkText={d.status_link_text}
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
