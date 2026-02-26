import { Suspense } from "react";

import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";

import * as Sentry from "@sentry/nextjs";

import { APPLY_SIGNUP_DEFAULTS, getApplySignupStory } from "@/lib/storyblok/apply-signup";
import { getApplyStep0Story } from "@/lib/storyblok/apply-step0";
import { getApplyStep1Story } from "@/lib/storyblok/apply-step1";
import { getApplyStep2Story } from "@/lib/storyblok/apply-step2";
import { getApplyStep3Story } from "@/lib/storyblok/apply-step3";
import { getApplyStep4Story } from "@/lib/storyblok/apply-step4";
import { getApplyStep5Story } from "@/lib/storyblok/apply-step5";
import { createClient, createServiceClient } from "@/lib/supabase/server";

import { ApplicationWizard } from "./application-wizard";
import { SignupSections } from "./blocks";
import { EmailGate } from "./components";

function ValueProposition() {
  return (
    <div className="mb-6 overflow-hidden rounded-lg border border-base-300/50 bg-base-100">
      <div className="relative h-40 w-full">
        <Image
          src="/camp-photo.webp"
          alt="Waffles & House camp serving waffles at Burning Man"
          fill
          className="object-cover"
          priority
        />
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

export default async function ApplyPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const isDraft = "_storyblok" in params || params.draft === "true";
  const storyblokVersion = isDraft ? ("draft" as const) : ("published" as const);

  const [supabase, signupStory, step0Story, step1Story, step2Story, step3Story, step4Story, step5Story] =
    await Promise.all([
      createClient(),
      getApplySignupStory(storyblokVersion),
      getApplyStep0Story(storyblokVersion),
      getApplyStep1Story(storyblokVersion),
      getApplyStep2Story(storyblokVersion),
      getApplyStep3Story(storyblokVersion),
      getApplyStep4Story(storyblokVersion),
      getApplyStep5Story(storyblokVersion),
    ]);
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const signupSections = signupStory?.content.sections;

  // Storyblok Visual Editor preview: determine which content type is being edited.
  // _storyblok_c contains the content type technical name (e.g., "apply_step-0", "apply_signup").
  // Route preview to the correct view so CMS editors see the content they're editing.
  const isStoryblokPreview = "_storyblok" in params;
  const storyblokComponent = typeof params._storyblok_c === "string" ? params._storyblok_c : null;
  const isSignupPreview = isStoryblokPreview && storyblokComponent === "apply_signup";

  // Map Storyblok component names to wizard step numbers for preview routing
  const STEP_COMPONENT_MAP: Record<string, number> = {
    "apply_step-0": 0,
    "apply_step-1": 1,
    "apply_step-2": 2,
    "apply_step-3": 3,
    "apply_step-4": 4,
    "apply_step-5": 5,
  };
  const previewStep = storyblokComponent ? STEP_COMPONENT_MAP[storyblokComponent] : undefined;
  const isWizardPreview = isStoryblokPreview && previewStep !== undefined;

  if ((!user && !isWizardPreview) || isSignupPreview) {
    return (
      <div className="w-full max-w-md sm:max-w-lg md:max-w-xl lg:max-w-2xl" data-theme-preset="waffles">
        <div className="mockup-window border border-base-300 bg-base-100 shadow-lg">
          <div className="space-y-6 bg-white px-4 py-6 sm:px-6 sm:py-8 md:px-8 md:py-10">
            {signupSections && signupSections.length > 0 ? (
              <SignupSections sections={signupSections} />
            ) : (
              <>
                <div className="text-center">
                  <h1 className="mb-2 font-bold text-3xl">{APPLY_SIGNUP_DEFAULTS.hero.title}</h1>
                  <p className="text-base-content/80">{APPLY_SIGNUP_DEFAULTS.hero.subtitle}</p>
                </div>
                <ValueProposition />
                <EmailGate />
              </>
            )}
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

  // Skip profile/application checks in preview mode (no auth available in iframe)
  if (!isStoryblokPreview && user) {
    const serviceClient = createServiceClient();
    const currentYear = new Date().getFullYear();

    // Profile id = auth user id, check if user has a profile and application
    const { data: profile } = await serviceClient.from("profiles").select("id, email").eq("id", user.id).single();

    Sentry.captureMessage("Apply page - profile lookup", {
      level: "info",
      extra: {
        user_email: user.email,
        profile_id: profile?.id || null,
        profile_email: profile?.email || null,
        year: currentYear,
      },
    });

    if (profile) {
      // Check for submitted application (not draft)
      const { data: application } = await serviceClient
        .from("applications")
        .select("status")
        .eq("user_id", profile.id)
        .eq("year", currentYear)
        .single();

      Sentry.captureMessage("Apply page - application lookup", {
        level: "info",
        extra: {
          profile_id: profile.id,
          application_status: application?.status || null,
          should_redirect: application && application.status !== "draft",
        },
      });

      if (application && application.status !== "draft") {
        // Already submitted - redirect to status page
        redirect("/apply/status");
      }
    }
  }

  return (
    <div className="w-full max-w-md sm:max-w-lg md:max-w-2xl lg:max-w-3xl" data-theme-preset="waffles">
      <div className="mockup-window border border-base-300 bg-base-100 shadow-lg">
        <div className="space-y-6 bg-white px-4 py-6 sm:px-6 sm:py-8 md:px-8 md:py-10">
          <div className="text-center">
            <h1 className="mb-2 font-bold text-3xl">Camper Application</h1>
            <p className="text-base-content/80">Join our community for Burning Man {new Date().getFullYear()}</p>
          </div>
          <Suspense fallback={<div className="py-12 text-center text-base-content/60">Loading...</div>}>
            <ApplicationWizard
              step0Sections={step0Story?.content.sections ?? null}
              step1Sections={step1Story?.content.sections ?? null}
              step2Sections={step2Story?.content.sections ?? null}
              step3Sections={step3Story?.content.sections ?? null}
              step4Sections={step4Story?.content.sections ?? null}
              step5Sections={step5Story?.content.sections ?? null}
              preview={isWizardPreview}
              previewStep={previewStep ?? 0}
            />
          </Suspense>
        </div>
      </div>
    </div>
  );
}
