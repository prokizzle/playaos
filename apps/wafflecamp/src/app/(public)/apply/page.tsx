import { Suspense } from "react";

import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";

import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import type { Metadata } from "next";

import { redirectToPlayaosPortal } from "@/lib/playaos/dispositions";
import { globalBackend } from "@/lib/playaos/flag";
import { APPLY_SIGNUP_DEFAULTS, getApplySignupStory } from "@/lib/storyblok/apply-signup";
import { getApplyStep0Story } from "@/lib/storyblok/apply-step0";
import { getApplyStep1Story } from "@/lib/storyblok/apply-step1";
import { getApplyStep2Story } from "@/lib/storyblok/apply-step2";
import { getApplyStep3Story } from "@/lib/storyblok/apply-step3";
import { getApplyStep4Story } from "@/lib/storyblok/apply-step4";
import { getApplyStep5Story } from "@/lib/storyblok/apply-step5";
import { SUPABASE_REQUEST_TIMEOUT_MS } from "@/lib/supabase/fetch-timeout";
import { createClient, createServiceClient } from "@/lib/supabase/server";

import { sendMagicLink } from "./actions";
import { ApplicationWizard } from "./application-wizard";
import { SignupSections } from "./blocks";
import { EmailGate } from "./components";

export const maxDuration = 60;

export const metadata: Metadata = {
  title: "Apply to Join | Waffles & House",
  description:
    "Apply to join Waffles & House, a ~100 person participatory Burning Man theme camp serving waffles, house music, and community since 2018.",
};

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

export default async function ApplyPage() {
  // PLAYAOS_BACKEND=playaos: no PlayaOS endpoint covers this flow yet, and every
  // step below reads or writes the legacy database. Link out to the portal's
  // apply page until the page swap lands (ADR-103 D6).
  redirectToPlayaosPortal("/apply");

  const version = "published" as const;

  const [supabase, signupStory, step0Story, step1Story, step2Story, step3Story, step4Story, step5Story] =
    await Promise.all([
      createClient(),
      getApplySignupStory(version),
      getApplyStep0Story(version),
      getApplyStep1Story(version),
      getApplyStep2Story(version),
      getApplyStep3Story(version),
      getApplyStep4Story(version),
      getApplyStep5Story(version),
    ]);
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  // A timed-out auth check must not fall through to the signup form — a
  // signed-in applicant would be asked for their email again. Let the error
  // boundary offer a retry instead.
  if (authError && isAuthRetryableFetchError(authError)) {
    throw authError;
  }

  const signupSections = signupStory?.content.sections;

  if (!user) {
    return (
      <div className="w-full max-w-md sm:max-w-lg md:max-w-xl lg:max-w-2xl" data-theme-preset="waffles">
        <div className="rounded-2xl bg-white shadow-2xl ring-1 ring-amber-100">
          <div className="space-y-6 px-4 py-6 sm:px-6 sm:py-8 md:px-8 md:py-10">
            {signupSections && signupSections.length > 0 ? (
              <SignupSections sections={signupSections} actions={{ sendMagicLink }} backend={globalBackend()} />
            ) : (
              <>
                <div className="text-center">
                  <h1 className="mb-2 font-bold text-3xl">{APPLY_SIGNUP_DEFAULTS.hero.title}</h1>
                  <p className="text-base-content/80">{APPLY_SIGNUP_DEFAULTS.hero.subtitle}</p>
                </div>
                <ValueProposition />
                <EmailGate actions={{ sendMagicLink }} backend={globalBackend()} />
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

  const serviceClient = createServiceClient({ timeoutMs: SUPABASE_REQUEST_TIMEOUT_MS });
  const currentYear = new Date().getFullYear();

  // Profile id = auth user id, check if user has a profile and application.
  // A failed lookup (e.g. timeout) must not be read as "no row" — that would
  // show the wizard to someone who already applied — so errors throw.
  const { data: profile, error: profileError } = await serviceClient
    .from("profiles")
    .select("id, email, role, status")
    .eq("id", user.id)
    .maybeSingle();
  if (profileError) throw profileError;

  if (profile) {
    // Check for submitted application (not draft)
    const { data: application, error: applicationError } = await serviceClient
      .from("applications")
      .select("status")
      .eq("user_id", profile.id)
      .eq("year", currentYear)
      .maybeSingle();
    if (applicationError) throw applicationError;

    if (application && application.status !== "draft") {
      // Already submitted - redirect to status page
      redirect("/apply/status");
    }
  }

  return (
    <div className="w-full max-w-md sm:max-w-lg md:max-w-2xl lg:max-w-3xl" data-theme-preset="waffles">
      <div className="rounded-2xl bg-white shadow-2xl ring-1 ring-amber-100">
        <div className="space-y-6 px-4 py-6 sm:px-6 sm:py-8 md:px-8 md:py-10">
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
            />
          </Suspense>
        </div>
      </div>
    </div>
  );
}
