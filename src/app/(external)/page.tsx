import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";

import type { Metadata } from "next";

import { getLandingStory, LANDING_DEFAULTS } from "@/lib/storyblok/landing";
import { createClient } from "@/lib/supabase/server";

import { LandingSections } from "./blocks";

export const metadata: Metadata = {
  title: "Waffles & House | Burning Man Theme Camp",
  description:
    "Join Waffles & House, a participatory theme camp at Burning Man serving unlimited waffles, house music, and community.",
};

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const isDraft = "_storyblok" in params || params.draft === "true";
  const storyblokVersion = isDraft ? ("draft" as const) : ("published" as const);

  const [supabase, landingStory] = await Promise.all([createClient(), getLandingStory(storyblokVersion)]);
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const sections = landingStory?.content.sections;

  // Show landing page for unauthenticated users (or Storyblok preview)
  if (!user || "_storyblok" in params) {
    return (
      <div data-theme="cyberpunk" className="flex min-h-screen flex-col items-center bg-base-100 px-4 py-8">
        {/* Logo */}
        <div className="mb-8">
          <Image src="/wafflecamp.webp" alt="Waffles & House" width={200} height={200} className="rounded-2xl" />
        </div>

        <div className="w-full max-w-md sm:max-w-lg" data-theme-preset="waffles">
          <div className="mockup-window border border-base-300 bg-base-100 shadow-lg">
            <div className="space-y-6 bg-white px-4 py-6 sm:px-6 sm:py-8">
              {sections && sections.length > 0 ? <LandingSections sections={sections} /> : <LandingPageFallback />}
            </div>
          </div>

          {/* Footer links */}
          <footer className="mt-8 flex justify-center gap-4 text-base-content/60 text-sm">
            <Link href="/terms" className="hover:text-base-content hover:underline">
              Terms of Service
            </Link>
            <span>·</span>
            <Link href="/privacy" className="hover:text-base-content hover:underline">
              Privacy Policy
            </Link>
          </footer>
        </div>
      </div>
    );
  }

  // Profile id = auth user id (1:1 relationship, auto-created by trigger)
  const { data: profile } = await supabase.from("profiles").select("role, status").eq("id", user.id).single();

  if (!profile) {
    // Profile should have been auto-created, redirect to apply
    redirect("/apply");
  }

  // Route based on role/status
  if (profile.status === "pending") {
    redirect("/apply/status");
  }

  if (profile.role === "admin") {
    redirect("/admin/dashboard");
  }

  redirect("/member/dashboard");
}

function LandingPageFallback() {
  const d = LANDING_DEFAULTS.hero;

  return (
    <>
      {/* Hero section */}
      <div className="text-center">
        <h1 className="mb-2 font-bold text-3xl">{d.title}</h1>
        <p className="text-base-content/80">{d.subtitle}</p>
      </div>

      {/* Camp photo */}
      <div className="overflow-hidden rounded-lg">
        <div className="relative h-48 w-full">
          <Image
            src="/camp-photo.webp"
            alt="Waffles & House camp serving waffles at Burning Man"
            fill
            className="object-cover"
            priority
          />
        </div>
      </div>

      {/* About */}
      <div className="space-y-3 text-center">
        <p className="text-base-content/80 text-sm">{d.description}</p>
        <ul className="space-y-1 text-base-content/60 text-sm">
          {d.perks.map((perk) => (
            <li key={perk}>{perk}</li>
          ))}
        </ul>
      </div>

      {/* CTA buttons */}
      <div className="space-y-3">
        <Link href="/apply" className="btn btn-primary btn-block">
          {d.apply_button_text}
        </Link>
        <Link href="/login" className="btn btn-outline btn-block">
          {d.login_button_text}
        </Link>
      </div>

      {/* Check status link */}
      <p className="text-center text-base-content/60 text-sm">
        {d.status_text}{" "}
        <Link href="/apply/status" className="link link-primary">
          {d.status_link_text}
        </Link>
      </p>
    </>
  );
}
